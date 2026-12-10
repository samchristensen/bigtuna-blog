package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"crypto/tls"
	"errors"
	"io"
	"log"
	"mime"
	"net"
	"net/http"
	"net/http/httptrace"
	"net/netip"
	"os"
	"os/signal"
	"slices"
	"sync/atomic"
	"syscall"
	"time"

	"tailscale.com/tsnet"
)

const (
	chatPath = "/v1/chat/completions"
	maxBody  = 2 << 20
)

type bridge struct {
	token      [sha256.Size]byte
	gatewayKey string
	upstream   string
	transport  http.RoundTripper
	ready      atomic.Bool
	slots      chan struct{}
}

func (b *bridge) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	switch r.URL.EscapedPath() {
	case "/healthz":
		if r.Method == http.MethodGet {
			w.WriteHeader(http.StatusOK)
			return
		}
	case "/readyz":
		if r.Method == http.MethodGet {
			if !b.ready.Load() {
				http.Error(w, "bridge not ready", http.StatusServiceUnavailable)
				return
			}
			w.WriteHeader(http.StatusNoContent)
			return
		}
	case chatPath:
		if r.Method == http.MethodPost && r.URL.RawQuery == "" && !r.URL.ForceQuery && !r.URL.IsAbs() {
			b.chat(w, r)
			return
		}
	}
	http.NotFound(w, r)
}

func (b *bridge) chat(w http.ResponseWriter, r *http.Request) {
	if !b.ready.Load() {
		http.Error(w, "bridge not ready", http.StatusServiceUnavailable)
		return
	}
	auth := r.Header.Values("Authorization")
	if len(auth) != 1 {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	digest := sha256.Sum256([]byte(auth[0]))
	if subtle.ConstantTimeCompare(digest[:], b.token[:]) != 1 {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	mediaType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if mediaType != "application/json" {
		http.Error(w, "expected JSON", http.StatusUnsupportedMediaType)
		return
	}
	select {
	case b.slots <- struct{}{}:
		defer func() { <-b.slots }()
	default:
		http.Error(w, "bridge busy", http.StatusTooManyRequests)
		return
	}
	payload, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBody))
	if err != nil {
		var limit *http.MaxBytesError
		if errors.As(err, &limit) {
			http.Error(w, "request too large", http.StatusRequestEntityTooLarge)
			return
		}
		http.Error(w, "could not read request", http.StatusBadRequest)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Minute)
	defer cancel()
	ctx = httptrace.WithClientTrace(ctx, &httptrace.ClientTrace{
		TLSHandshakeDone: func(_ tls.ConnectionState, err error) {
			if err != nil {
				log.Print("Gateway TLS: handshake did not complete")
			}
		},
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, b.upstream+chatPath, bytes.NewReader(payload))
	if err != nil {
		http.Error(w, "bridge configuration error", http.StatusBadGateway)
		return
	}
	// Build the request from scratch: never relay client headers, URLs, or credentials.
	req.Header.Set("Authorization", "Bearer "+b.gatewayKey)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "text/event-stream, application/json")
	// RoundTrip does not follow redirects, so the gateway key cannot be redirected.
	resp, err := b.transport.RoundTrip(req)
	if err != nil {
		// Log only transport categories, not raw errors, URLs, headers or bodies.
		var certErr *tls.CertificateVerificationError
		var netErr net.Error
		switch {
		case errors.As(err, &certErr):
			log.Print("Gateway transport: TLS certificate verification failed")
		case errors.As(err, &netErr) && netErr.Timeout():
			log.Print("Gateway transport: timeout")
		default:
			log.Print("Gateway transport: failure")
		}
		http.Error(w, "gateway unavailable", http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		status := resp.StatusCode
		if status < 400 || status > 599 {
			status = http.StatusBadGateway
		}
		http.Error(w, "gateway rejected the request", status)
		return
	}
	responseType, _, _ := mime.ParseMediaType(resp.Header.Get("Content-Type"))
	if responseType != "text/event-stream" && responseType != "application/json" {
		http.Error(w, "unexpected gateway response", http.StatusBadGateway)
		return
	}
	w.Header().Set("Content-Type", responseType)
	if responseType == "application/json" {
		_, _ = io.Copy(w, resp.Body)
		return
	}
	// Flush as bytes arrive so the writing assistant sees streaming tool calls.
	controller := http.NewResponseController(w)
	if controller.Flush() != nil {
		return
	}
	buf := make([]byte, 16<<10)
	for {
		n, err := resp.Body.Read(buf)
		if n > 0 {
			if _, writeErr := w.Write(buf[:n]); writeErr != nil {
				return
			}
			if controller.Flush() != nil {
				return
			}
		}
		if err != nil {
			return
		}
	}
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	// Railway's network drops full-size tunnel packets: TCP to the gateway connects but the
	// TLS certificate never arrives. A smaller tunnel MTU lowers the MSS we advertise, so the
	// gateway sends segments that fit. Must be set before tsnet starts.
	if os.Getenv("TS_DEBUG_MTU") == "" {
		_ = os.Setenv("TS_DEBUG_MTU", "1100")
	}
	token, key := os.Getenv("BRIDGE_TOKEN"), os.Getenv("LLM_API_KEY")
	// The gateway's MagicDNS name (TLS is verified against it) and its tailnet IP, which the
	// dialer pins so the name can't be resolved to some other peer.
	gatewayHost := os.Getenv("LLM_GATEWAY_HOST")
	gatewayIP, ipErr := netip.ParseAddr(os.Getenv("LLM_GATEWAY_IP"))
	gatewayAddress := net.JoinHostPort(gatewayHost, "443")
	gatewayIPPort := netip.AddrPortFrom(gatewayIP, 443).String()
	b := &bridge{token: sha256.Sum256([]byte("Bearer " + token)), gatewayKey: key,
		upstream: "https://" + gatewayHost, slots: make(chan struct{}, 8)}
	var ts *tsnet.Server
	if len(token) >= 32 && key != "" && gatewayHost != "" && ipErr == nil {
		// Refuse to enroll if Railway didn't attach the persistent state volume.
		const stateDir = "/state"
		if os.Getenv("RAILWAY_VOLUME_MOUNT_PATH") != stateDir {
			log.Fatal("Tailscale state volume missing")
		}
		ts = &tsnet.Server{Dir: stateDir, Hostname: "railway-blog-llm-bridge", AuthKey: os.Getenv("TS_AUTHKEY"),
			Logf: func(string, ...any) {}, UserLogf: func(string, ...any) {}}
		defer ts.Close()
		b.transport = &http.Transport{
			// Keep the ClientHello small on the userspace tunnel path. Normal
			// certificate and hostname verification still apply.
			TLSClientConfig: &tls.Config{
				MinVersion:       tls.VersionTLS13,
				CurvePreferences: []tls.CurveID{tls.X25519, tls.CurveP256},
			},
			DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
				if addr != gatewayAddress {
					return nil, errors.New("unexpected gateway destination")
				}
				dialCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
				defer cancel()
				local, err := ts.LocalClient()
				if err != nil {
					return nil, err
				}
				status, err := local.Status(dialCtx)
				if err != nil {
					return nil, err
				}
				for _, peer := range status.Peer {
					if slices.Contains(peer.TailscaleIPs, gatewayIP) && peer.Tags != nil && slices.Contains(peer.Tags.AsSlice(), "tag:llm") {
						conn, err := ts.Dial(dialCtx, network, gatewayIPPort)
						if err != nil {
							log.Print("Gateway dial: tailnet TCP connection failed")
						}
						return conn, err
					}
				}
				log.Print("Gateway dial: expected peer absent from tailnet map")
				return nil, errors.New("expected peer absent")
			},
			TLSHandshakeTimeout: 10 * time.Second, ResponseHeaderTimeout: 90 * time.Second,
			IdleConnTimeout: 60 * time.Second, ForceAttemptHTTP2: true,
		}
		go func() {
			status, err := ts.Up(ctx)
			if err != nil {
				log.Print("Tailscale did not come online")
				return
			}
			b.ready.Store(true)
			log.Print("Tailscale connected")
			if status.Self == nil || status.Self.Tags == nil || !slices.Contains(status.Self.Tags.AsSlice(), "tag:railway-blog") {
				log.Print("Tailscale identity: expected bridge tag absent")
			}
		}()
	} else {
		log.Print("Bridge inactive; waiting for credentials and gateway address")
	}
	// A blank host binds both address families in Railway; no listener is opened on tsnet.
	srv := &http.Server{Addr: ":" + port, Handler: b, ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout: 20 * time.Second, WriteTimeout: 6 * time.Minute, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 16 << 10}
	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdownCtx)
	}()
	if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		log.Fatal("bridge HTTP listener failed")
	}
}
