package main

import (
	"bufio"
	"crypto/sha256"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestBridge(t *testing.T) {
	release := make(chan struct{})
	upstream := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" || r.URL.String() != chatPath || r.Header.Get("Authorization") != "Bearer gateway-key" || r.Header.Get("X-Test-Untrusted") != "" {
			t.Error("unexpected upstream request")
		}
		body, _ := io.ReadAll(r.Body)
		switch string(body) {
		case `{"redirect":true}`:
			http.Redirect(w, r, "/admin", 302)
		case `{"stream":true}`:
			w.Header().Set("Content-Type", "text/event-stream")
			fmt.Fprint(w, "data: {\"tool_calls\":[]}\n\n")
			w.(http.Flusher).Flush()
			select {
			case <-release:
			case <-r.Context().Done():
				return
			}
			fmt.Fprint(w, "data: [DONE]\n\n")
		default:
			t.Error("unexpected upstream body")
		}
	}))
	defer upstream.Close()
	b := &bridge{token: sha256.Sum256([]byte("Bearer client-token")), gatewayKey: "gateway-key",
		upstream: upstream.URL, transport: upstream.Client().Transport, slots: make(chan struct{}, 1)}
	for _, tc := range []struct {
		method, path, token, ct, body string
		status                        int
	}{
		{"GET", "/healthz", "", "", "", 204}, {"GET", "/readyz", "", "", "", 503},
		{"POST", chatPath, "client-token", "application/json", "{}", 503},
		{"GET", "/v1/models", "client-token", "", "", 404},
	} {
		check(t, b, tc.method, tc.path, tc.token, tc.ct, tc.body, tc.status)
	}
	b.ready.Store(true)
	check(t, b, "POST", chatPath+"?x=1", "client-token", "application/json", "{}", 404)
	check(t, b, "POST", chatPath, "gateway-key", "application/json", "{}", 401)
	check(t, b, "POST", chatPath, "client-token", "text/plain", "{}", 415)
	check(t, b, "POST", chatPath, "client-token", "application/json", strings.Repeat("x", maxBody+1), 413)
	check(t, b, "POST", chatPath, "client-token", "application/json", `{"redirect":true}`, 502)
	server := httptest.NewServer(b)
	defer server.Close()
	client := &http.Client{Timeout: 3 * time.Second}
	req := request("POST", server.URL+chatPath, "client-token", "application/json", `{"stream":true}`)
	// A real HTTP client must read the first chunk before upstream is allowed to finish.
	resp, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	reader := bufio.NewReader(resp.Body)
	first, err := reader.ReadString('\n')
	if err != nil || resp.StatusCode != 200 || !strings.Contains(first, "tool_calls") {
		t.Fatalf("stream not delivered: %q %v", first, err)
	}
	close(release)
	rest, err := io.ReadAll(reader)
	if err != nil || !strings.Contains(string(rest), "[DONE]") {
		t.Fatalf("stream incomplete: %v", err)
	}
}

func request(method, path, token, ct, body string) *http.Request {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if req.URL.IsAbs() {
		req.RequestURI = ""
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	req.Header.Set("Content-Type", ct)
	req.Header.Set("X-Test-Untrusted", "never forward")
	return req
}

func check(t *testing.T, b *bridge, method, path, token, ct, body string, want int) {
	t.Helper()
	rec := httptest.NewRecorder()
	b.ServeHTTP(rec, request(method, path, token, ct, body))
	if rec.Code != want {
		t.Errorf("%s %s = %d, want %d", method, path, rec.Code, want)
	}
	if rec.Header().Get("Location") != "" {
		t.Error("redirect escaped bridge")
	}
}
