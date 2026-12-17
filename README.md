# ay-gateway

ay-gateway is one local endpoint for your AI subscriptions and API keys. It serves
OpenAI-, Anthropic- and Gemini-compatible APIs, so Claude Code, Codex, OpenAI SDKs and other
agents can use any account you have signed in or configured. It picks a credential per
request, rotates between accounts and cools down an account that hits a rate limit.

## AyStack
- [ay-gateway](https://github.com/tanguc/ay-gateway): one local endpoint for all your AI providers
- [aybar](https://github.com/tanguc/aybar): menu bar usage and quotas across every account
- [ay-logbook](https://github.com/tanguc/ay-logbook): durable archive of every request and response
- [ay-bulkhead](https://github.com/tanguc/ay-bulkhead): keeps one set of accounts sealed off from another inside a gateway

## Client APIs

The gateway listens on port 8317 by default.

| Protocol | Routes |
| --- | --- |
| OpenAI | `/v1/chat/completions`, `/v1/completions`, `/v1/responses` (HTTP and WebSocket), `/v1/models`, images, audio, video, `/v1/realtime` |
| Anthropic | `/v1/messages`, `/v1/messages/count_tokens` |
| Gemini | `/v1beta/models/*` (generateContent, streamGenerateContent), `/v1beta/interactions` |

Requests are translated between protocols. A Claude Code session can run on a Codex or Gemini
account, and an OpenAI client can call a Claude model.

## Providers

Sign in with an account (OAuth or device code), with the login flag shown:

| Provider | Login flag |
| --- | --- |
| Claude (Claude Code subscription) | `-claude-login` |
| OpenAI Codex (ChatGPT subscription) | `-codex-login`, or `-codex-device-login` on a headless machine |
| xAI Grok | `-xai-login` |
| GitHub Copilot | `-copilot-login`, with `-copilot-host acme.ghe.com` for a GHE.com tenant |
| Google Antigravity | `-antigravity-login` (needs `AY_ANTIGRAVITY_CLIENT_ID` and `AY_ANTIGRAVITY_CLIENT_SECRET`) |
| Kimi | `-kimi-login` (kimi.com) or `-kimi-ai-login` (kimi.ai) |
| Devin | `-devin-login` |
| Meta Muse | `-meta-login` |

Use API keys, configured under `api-keys:` in the config file:

- Gemini API and Gemini Interactions
- Vertex AI
- Claude API, including Claude Console credit balances at `/v1/claude/credits` and a Claude login's plan usage at `/v1/claude/usage`
- OpenAI Codex API keys
- xAI
- Meta Model API
- any OpenAI-compatible provider (`openai-compatibility`, for example OpenRouter)

AI Studio Build sessions can connect over the `/v1/ws` WebSocket.

Each credential can carry a priority, a weight, a model prefix, model aliases, custom headers
and its own proxy. `config.example.yaml` documents every field.

## Quick start

Build from source. You need Go (version in `go.mod`) and a C toolchain if you want plugins.

```sh
git clone git@github.com:tanguc/ay-gateway.git
cd ay-gateway
go build -o ay-gateway ./cmd/server
```

Create a config from the example and set at least the client keys:

```sh
cp config.example.yaml config.yaml
```

- `access.api-keys`: the keys your clients send. Replace the placeholders.
- `server.host`: set `127.0.0.1` to listen on this machine only.
- `oauth.auth-dir`: where signed-in credentials are stored. Default `~/.ay-gateway`.
- `management.secret-key`: set it to enable the management API. Leave it empty to disable it.

Sign in to the accounts you want to use, then start the server:

```sh
./ay-gateway -config config.yaml -claude-login
./ay-gateway -config config.yaml -codex-login
./ay-gateway -config config.yaml
```

Point a client at it. Claude Code:

```sh
export ANTHROPIC_BASE_URL=http://127.0.0.1:8317
export ANTHROPIC_AUTH_TOKEN=<one of access.api-keys>
claude
```

OpenAI SDKs and Codex use `http://127.0.0.1:8317/v1` as the base URL with the same key.
[examples/claude-code-codex](examples/claude-code-codex/README.md) shows Claude Code running on
a Codex backend.

Other useful flags: `-tui` opens a terminal management UI, `-login-proxy` routes an OAuth login
through a proxy, `-local-model` uses the embedded model catalogs. Run `./ay-gateway -h` for
the full list.

A Dockerfile and `docker-compose.yml` are included. The compose file mounts `config.yaml`,
the auth directory, logs and plugins.

## Plugins

Plugins are shared libraries loaded at startup. A plugin exports one C entry point,
`ay_plugin_init`, and talks to the host through the ABI in `sdk/pluginabi`. Plugins can add
executors, auth providers, request and response translators, schedulers, management routes and
CLI commands. Enable them with `plugins.enabled` and `plugins.dir` in the config.

- [examples/plugin](examples/plugin/README.md): C, Go and Rust examples for each capability
- [ay-logbook](https://github.com/tanguc/ay-logbook): records every request and response
- [ay-bulkhead](https://github.com/tanguc/ay-bulkhead): seals one set of accounts off from another

## Management API

Set `management.secret-key` to enable it. Requests need that key, and only localhost is allowed
unless `management.allow-remote` is true. See [docs/management-api-v8.md](docs/management-api-v8.md).

More docs:

- [docs/sdk-usage.md](docs/sdk-usage.md): embed the gateway in a Go program
- [docs/sdk-advanced.md](docs/sdk-advanced.md): custom executors and translators
- [docs/sdk-access.md](docs/sdk-access.md): inbound authentication
- [docs/sdk-watcher.md](docs/sdk-watcher.md): config and credential reloads
- [docs/lan-discovery.md](docs/lan-discovery.md): mDNS discovery on the local network
- [docs/websocket-tunnel.md](docs/websocket-tunnel.md): WebSocket tunnel
- [docs/codex-refresh-recovery.md](docs/codex-refresh-recovery.md): Codex token refresh recovery

## Versioning

ay-gateway follows semantic versioning, starting at 0.1.0. The Go module path is
`github.com/tanguc/ay-gateway`. Release builds set the version with
`-ldflags "-X main.Version=<version>"`; the binary prints it at startup and with `-h`.

Upgrading from 0.1: see [docs/migration-0.2.md](docs/migration-0.2.md).

## License

MIT. See [LICENSE](LICENSE).
