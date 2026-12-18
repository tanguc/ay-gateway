# Web-session providers (design)

Status: design, 2026-12-18. Nothing here is built yet.

A web-session provider serves a chat website the user is logged into in a browser, as if it were a regular provider. Clients keep using the standard Anthropic and OpenAI endpoints; the gateway talks to the site's own web API with the user's session.

```
client ──Anthropic/OpenAI API──> ay-gateway ──site web API + session cookies──> website
                                     │
                                     └── browser over CDP: login and traffic capture only
```

Target users install the stack on their own machine and log in with their own account, usually one account per site. Shared gateways use one client key per user and account-scope pins, as for the Claude accounts.

## Modes

| | Local mode | Online mode |
|---|---|---|
| Gateway | runs on the user's machine (with internet access) | runs on a remote host (VM) |
| Clients | on the same machine | on the user's machine, calling the remote gateway |
| Login | browser window on the user's machine | remote login: the host's browser streamed to the user's browser |
| Session stored | user's machine | remote host |

Both modes share the provider, the transport and the session handling; only the way the login reaches the user differs.

## Decisions

| Topic | Decision |
|---|---|
| Browser | chromedp (pure Go, no cgo, no Node). Use an installed Chrome, Edge or Brave; download Chrome for Testing into the data dir only when none is found. Always a dedicated `--user-data-dir` per site: Chrome 136+ ignores remote debugging on the default profile. |
| Login | Manual. The user signs in (SSO included) in a window opened without a debugging port or automation flags, so identity providers see a normal browser. The gateway then relaunches the same profile with `--remote-debugging-port=0` on loopback, reads all cookies with `Storage.getCookies` (HttpOnly and partitioned included) and the site's localStorage tokens, and stores them with the browser's User-Agent and header set. Login is done when the session cookie exists and an authenticated probe answers 200. |
| Server login | Remote login from the start: on a host without a screen, `login` prints a one-time, token-gated loopback URL. The page shows a CDP `Page.startScreencast` stream of the gateway's browser and sends back mouse and keyboard input (`Input.*`). Reach it through an SSH tunnel; the browser and its profile are removed after login. Copying a credential file from a desktop stays possible. |
| Capture | Developer command. Records the Network domain while the developer chats (requests, responses, SSE `eventSourceMessageReceived`, WebSocket frames) into HAR 1.2 with custom fields for streamed events. The HAR is the source for the site adapter and its fixture tests. |
| Transport | Decided per site after a replay spike. Default: Go HTTP with a Chrome TLS and HTTP/2 fingerprint (utls, already used for Claude), header order copied from the capture. A browser transport (requests issued inside the logged-in page) is built only for a site that needs per-request tokens minted by its own page code. Keep the transport behind an interface so a site can switch. |
| Session | Persist every `Set-Cookie` back to the credential, atomically. One refresher per credential. Consecutive 401/403 from an authenticated probe mark it `needs_login` (logs, management API); a bot-challenge page means "refresh clearance in the browser", not re-login. Other providers keep serving meanwhile. |
| Translation | Messages flattened into the site's format, system prompt included. Images and files through the site's upload flow. Model list read from the site, published with a unique alias suffix so it never joins another provider's load balancing. Tool calls native when the site supports them, otherwise emulated in the prompt and parsed from the reply. |
| Security | The credential is a full-account bearer secret: auth dir only, never logged, CDP bound to loopback, temporary profiles deleted, client keys and account-scope apply. |

## Phases

0. Document one target site's contract: login, chat with streaming, model list, uploads, tool support, and any edge/CDN cookies the data path must replay.
1. Replay spike: one turn with Go HTTP and the captured session. Decides the transport.
2. Provider: credential type, executor, translator (Anthropic and OpenAI), model registry, streaming, uploads, error states, fixture tests from the HAR.
3. Commands: `login <site>` (desktop window and remote screencast), `capture <site>`, credential import.
4. Shared-host deployment.

## Risks to check per site

- Device Bound Session Credentials (Chrome 146+ on Windows) make exported cookies short-lived unless the browser keeps refreshing them.
- Bot-clearance cookies may be bound to the IP, User-Agent and TLS fingerprint that solved the challenge: replay from the same host and profile.
- Sites change their web API without notice: keep fixture tests per adapter and fail with a clear error.
- Automated use may break a site's terms; one account per user, no pooling, and per-account rate limits keep the exposure low.
