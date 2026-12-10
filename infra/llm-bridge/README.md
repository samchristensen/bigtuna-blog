# Blog → tailnet LLM bridge

Separate Railway service in the `blog` project. `web` calls the bridge over Railway's private network. The bridge uses the in-process Tailscale userspace stack to call the `llm` node over HTTPS; it never opens a tailnet listener. No public domain, TCP proxy, subnet routes, or exit node. Never attach this service to a public domain.

## Deploy / enroll

1. Build/test locally with `docker build infra/llm-bridge`, or push a `llm-bridge-v*` tag at a reviewed commit to run the independent GitHub Actions image build. Set the Railway service's image to the resulting immutable digest (its own package: `ghcr.io/samchristensen/blog-llm-bridge:<full-sha>`, separate from the blog image). This never deploys `web`.
2. Attach a Railway volume at `/state` (one replica); this persists the Tailscale node identity across builds. Configure `PORT=8080` and keep the service private. Set the Railway health check to `/healthz` (HTTP 200 checks the listener); `GET /readyz` confirms initial Tailscale connection, not gateway auth or model health.
3. In the **tailnet policy**, assign ownership for `tag:railway-blog` to a trusted administrator and add the grant below. Inspect existing broad grants/ACLs: grants are additive. The bridge must not inherit unrelated access. Create a one-time, preauthorized auth key tagged `tag:railway-blog`; do not enable ephemeral mode. Put the key in the bridge's `TS_AUTHKEY` Railway secret. Delete the variable after confirmed enrollment; do not remove the volume.

   ```jsonc
   { "src": ["tag:railway-blog"], "dst": ["tag:llm"], "ip": ["tcp:443"] }
   ```

4. In the bridge set `BRIDGE_TOKEN` to a new secret (at least 32 characters; e.g. `openssl rand -hex 32`) and `LLM_API_KEY` to a dedicated gateway credential scoped to the blog's allowed models and a budget if available. Set `LLM_GATEWAY_HOST` to the gateway node's MagicDNS name (e.g. `llm.<tailnet>.ts.net`; TLS is verified against it) and `LLM_GATEWAY_IP` to its Tailscale IPv4 (the dialer only connects to that address, and only if the peer there carries `tag:llm`). The bridge does not enroll or forward until all four are present and the IP parses. Keep all credentials in service-specific Railway secrets. `web` never receives the gateway credential. Don't paste either value into chat or logs.
5. Before touching `web`, test from Railway's private network: `/readyz` should return 204, wrong/no token should return 401 for `POST /v1/chat/completions`, and authenticated chat should stream correctly with a model that supports tool calls. Test a harmless prompt with an explicit tool and check that a streamed tool call completes. Check the tagged node in Tailscale and confirm there are no bridge public domains or TCP proxies in Railway.
6. Record the old `web` provider variables securely for rollback. On `web` set `ASSISTANT_URL=http://llm-bridge.railway.internal:8080/v1`, `ASSISTANT_KEY` to the bridge token, `ASSISTANT_MODELS` to the approved model IDs, and optionally `ASSISTANT_NAME=Tailnet`. Apply together and test a real editor turn. Keep speech configuration unchanged. Rollback: restore the previous provider variables together and redeploy `web`. To retire the bridge, revoke its gateway credential, remove its Tailscale node, then remove the Railway service and volume.

The bridge sets a tunnel MTU of 1100 (`TS_DEBUG_MTU`; override it with a Railway variable). With Tailscale's default MTU, the TLS handshake to the gateway stalls on Railway because full-size packets are dropped.

The only forwarded route is `POST /v1/chat/completions`. The bridge rebuilds headers (so caller headers and the bridge token don't reach the gateway), never follows redirects, and neither records request bodies nor emits upstream error bodies. The upstream hostname and Tailscale IPv4 come from `LLM_GATEWAY_HOST` and `LLM_GATEWAY_IP`; if the gateway is re-enrolled with a different IP, update the variable and restart the bridge. To change the node's grants or tag, edit the actual tailnet access policy separately (don't commit secrets or private state).
