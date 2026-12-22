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
- ay CLI: the command line front end for the stack

## Requirements

- macOS, Apple silicon (arm64) or Intel (x86_64). The install steps below were run on macOS 26.7 on
  arm64. Release archives exist for both architectures.
- `curl`, `tar`, `shasum` and `openssl`, all of which ship with macOS.
- To build from source: Go 1.26.10 or newer (the `go` line in `go.mod`; tested with Go 1.27.4) and
  the Xcode Command Line Tools (`xcode-select --install`). The plugin loader uses cgo, so without a
  C compiler you get a binary that cannot load plugins.
- For sign-in with a provider account: a browser on the same Mac, or a way to open the printed URL.
  Using API keys only needs no browser.

## Install on macOS

Everything installs under your home directory. No `sudo` is involved.

### From a release

Release v0.2.0 publishes `ay-gateway_0.2.0_darwin_aarch64.tar.gz` (Apple silicon),
`ay-gateway_0.2.0_darwin_amd64.tar.gz` (Intel) and `checksums.txt`. Each archive holds the
`ay-gateway` binary, `LICENSE`, `README.md` and `config.example.yaml`.

```sh
VER=0.2.0
ARCH=$(uname -m | sed 's/arm64/aarch64/; s/x86_64/amd64/')   # aarch64 or amd64
mkdir -p ~/Downloads/ay-gateway && cd ~/Downloads/ay-gateway
curl -fLO "https://github.com/tanguc/ay-gateway/releases/download/v$VER/ay-gateway_${VER}_darwin_${ARCH}.tar.gz"
curl -fLO "https://github.com/tanguc/ay-gateway/releases/download/v$VER/checksums.txt"
grep "darwin_${ARCH}" checksums.txt | shasum -a 256 -c
```

The last command must print `ay-gateway_0.2.0_darwin_<arch>.tar.gz: OK`. If it prints anything
else, stop and download again.

```sh
mkdir -p extracted && tar -xzf ay-gateway_${VER}_darwin_${ARCH}.tar.gz -C extracted
mkdir -p ~/.local/bin
install -m 755 extracted/ay-gateway ~/.local/bin/ay-gateway
~/.local/bin/ay-gateway -h 2>&1 | head -1
```

That prints `ay-gateway Version: 0.2.0, Commit: ..., BuiltAt: ...`. Add `~/.local/bin` to your
`PATH` if you want to type `ay-gateway` without the full path.

The binary is not notarized. Files fetched with `curl` carry no quarantine flag and run as is. If
you downloaded the archive in a browser instead, macOS marks it quarantined and Gatekeeper blocks
the binary (see [Troubleshooting](#troubleshooting)). Clear the flag before the first run:

```sh
xattr -d com.apple.quarantine ~/.local/bin/ay-gateway
```

### From source

```sh
git clone git@github.com:tanguc/ay-gateway.git
cd ay-gateway
mkdir -p ~/.local/bin
go build -o ~/.local/bin/ay-gateway ./cmd/server
```

A first build downloads modules and takes a few minutes; later builds take seconds. To stamp a
version like the release builds do:

```sh
go build -ldflags "-s -w -X main.Version=0.2.0 -X main.Commit=$(git rev-parse --short HEAD) -X main.BuildDate=$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  -o ~/.local/bin/ay-gateway ./cmd/server
```

## Configure

The gateway reads one YAML file. It looks for `config.yaml` in the current directory unless you
pass `-config`. Under launchd the current directory is `/`, so always pass `-config` with an
absolute path. This guide keeps the file at `~/.config/ay-gateway/config.yaml`.

Create it with a fresh client key. The client key is what your tools send to the gateway; it is
not a provider credential.

```sh
mkdir -p ~/.config/ay-gateway ~/.local/share/ay-gateway/plugins
KEY=$(openssl rand -hex 24)
(umask 077 && cat > ~/.config/ay-gateway/config.yaml <<EOF
config-version: 8

server:
  host: "127.0.0.1"
  port: 8317

access:
  api-keys:
    - "$KEY"

oauth:
  auth-dir: "~/.ay-gateway"

plugins:
  enabled: true
  dir: "~/.local/share/ay-gateway/plugins"
EOF
)
chmod 600 ~/.config/ay-gateway/config.yaml
echo "client key: $KEY"
```

Keep the printed key; clients need it. You can read it again from the file.

- `server.host`: `127.0.0.1` listens on this Mac only. The default, an empty string, binds every
  interface, which you do not want on a laptop.
- `server.port`: 8317 by default.
- `access.api-keys`: the keys clients may send, as `Authorization: Bearer <key>` or `x-api-key`.
- `oauth.auth-dir`: where signed-in credentials and `kv.db` live. The default is `~/.ay-gateway`.
  A leading `~` is expanded to your home directory. Created on first start.
- `plugins.enabled` and `plugins.dir`: see [Plugins](#plugins) for exactly what is read. Setting
  `enabled: true` with an empty directory is harmless. Use an absolute path or `~`; a relative
  path is resolved against the working directory, which is `/` under launchd.
- `management.secret-key`: leave unset to keep the management API off.

The gateway rewrites this file on its first start: it adds `server.server-id`, drops comments and
normalizes quoting. The file must be writable by you. Keep your own notes elsewhere.
`config.example.yaml` documents every field; it is also in each release archive.

### Stored conversation content

Settings that write prompts or responses to disk are off by default. Each one is opt-in:

| Setting | What it writes | Default |
| --- | --- | --- |
| `observability.logs.request-log` | every proxied request and response, with headers and bodies, to the logs directory | `false` |
| `observability.logs.error-request-logs` | the same dump, only for failed requests (`error-*.log`, newest `error-logs-max-files` kept) | `false` |
| archive plugin (for example [ay-logbook](https://github.com/tanguc/ay-logbook)) | every request and response, durably | not loaded unless you install it and set `plugins.configs.<id>.enabled` |

With all three off, a failed request still produces the normal application log line (status,
error text, request id), but no request or response body is saved. Application logs
(`logging-to-file`, `debug`) and usage counters (`usage-statistics-enabled`) don't record request
or response bodies; error lines carry the upstream error text only.

One thing is on by default: the local key-value store (`<auth-dir>/kv.db`). It keeps session
replay state such as signed reasoning blocks (1 hour) and Claude web search results (24 hours)
so a conversation survives a gateway restart. Set `server.kv-store.disabled: true` to keep that
state in memory only.

### Sign in to providers

Skip this step if you only use API keys from the `api-keys` section of the config. Each login opens
a browser, listens on a local callback port and writes a credential file to the auth dir. These
steps need a real provider account, so they are not covered by the sandbox checks behind this
guide.

```sh
~/.local/bin/ay-gateway -config ~/.config/ay-gateway/config.yaml -claude-login
~/.local/bin/ay-gateway -config ~/.config/ay-gateway/config.yaml -codex-login
```

The login flags are listed under [Providers](#providers). On a Mac without a usable browser add
`-no-browser` to get a URL to open elsewhere, or use `-codex-device-login` for Codex. Logins are
picked up while the service runs; no restart is needed after adding one.

## Run as a service

A LaunchAgent starts the gateway when you log in and restarts it if it exits. launchd does not
expand `~` or `$HOME` in a plist, so the heredoc below lets your shell write absolute paths.

```sh
mkdir -p ~/Library/LaunchAgents ~/Library/Logs/ay-gateway
cat > ~/Library/LaunchAgents/local.ay-gateway.plist <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>local.ay-gateway</string>
  <key>ProgramArguments</key>
  <array>
    <string>$HOME/.local/bin/ay-gateway</string>
    <string>-config</string>
    <string>$HOME/.config/ay-gateway/config.yaml</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>StandardOutPath</key>
  <string>$HOME/Library/Logs/ay-gateway/ay-gateway.out.log</string>
  <key>StandardErrorPath</key>
  <string>$HOME/Library/Logs/ay-gateway/ay-gateway.err.log</string>
</dict>
</plist>
EOF
plutil -lint ~/Library/LaunchAgents/local.ay-gateway.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/local.ay-gateway.plist
```

Day to day:

```sh
launchctl kickstart -k gui/$(id -u)/local.ay-gateway   # restart
launchctl print gui/$(id -u)/local.ay-gateway | grep -E 'state|pid'
launchctl bootout gui/$(id -u)/local.ay-gateway        # stop and unload
tail -f ~/Library/Logs/ay-gateway/ay-gateway.out.log
```

The gateway logs to stdout by default, so the interesting lines land in `ay-gateway.out.log`.
Errors that stop startup land in `ay-gateway.err.log` and the out log. The plist stays loaded across
logins; run `bootstrap` again after a `bootout`.

launchd jobs cannot read external or removable volumes without extra privacy permission. Keep the
binary, config, auth dir and plugin dir on the internal disk. If your home directory or `~/.local`
is a symlink onto an external volume, the agent will fail to start or read its files after a
reboot, before the volume mounts.

If you change the label, change the file name and the `launchctl` commands to match.

## Verify

The root path needs no key, which makes it a liveness check:

```sh
curl -s http://127.0.0.1:8317/
```

```json
{"endpoints":["POST /v1/chat/completions","POST /v1/completions","GET /v1/models"],"message":"ay-gateway Server"}
```

Then list models with your client key:

```sh
KEY=$(awk '/api-keys:/{getline; gsub(/[ "-]/,""); print; exit}' ~/.config/ay-gateway/config.yaml)
curl -s http://127.0.0.1:8317/v1/models -H "Authorization: Bearer $KEY"
```

With no account or API key configured the list is empty: `{"data":[],"object":"list"}`. After a
login or an `api-keys` entry it holds one object per model, each with `id`, `object`, `created`
and `owned_by`. A wrong or missing key returns HTTP 401. If curl cannot connect, see
[Troubleshooting](#troubleshooting).

Point a client at it. Claude Code:

```sh
export ANTHROPIC_BASE_URL=http://127.0.0.1:8317
export ANTHROPIC_AUTH_TOKEN=<your client key>
claude
```

OpenAI SDKs and Codex use `http://127.0.0.1:8317/v1` as the base URL with the same key.
[examples/claude-code-codex](examples/claude-code-codex/README.md) shows Claude Code running on
a Codex backend.

## Update

Releases: download and verify the new archive as in [From a release](#from-a-release) with the new
`VER`, then replace the binary by renaming a new file over it (copying over a running signed binary
in place can make macOS kill it), and restart:

```sh
install -m 755 extracted/ay-gateway ~/.local/bin/ay-gateway.new
mv -f ~/.local/bin/ay-gateway.new ~/.local/bin/ay-gateway
launchctl kickstart -k gui/$(id -u)/local.ay-gateway
~/.local/bin/ay-gateway -h 2>&1 | head -1
```

From source: `git pull`, run the same `go build` as above to a `.new` file, then the `mv` and
`kickstart` lines.

Config, credentials and the plist stay as they are. Read the release notes first; a major step
such as 0.1 to 0.2 has its own notes in [docs/migration-0.2.md](docs/migration-0.2.md). Plugins
built against an older ABI must be rebuilt (see [Plugins](#plugins)).

## Uninstall

Stop the service first, then remove what the install created.

```sh
launchctl bootout gui/$(id -u)/local.ay-gateway
rm -f ~/Library/LaunchAgents/local.ay-gateway.plist
rm -f ~/.local/bin/ay-gateway ~/.local/bin/ay-gateway.new
rm -rf ~/Library/Logs/ay-gateway
rm -rf ~/.local/share/ay-gateway
rm -rf ~/Downloads/ay-gateway
rm -rf "${TMPDIR:-/tmp}/ay-pluginhost"
```

What each line removes:

| Path | Content |
| --- | --- |
| `~/Library/LaunchAgents/local.ay-gateway.plist` | the LaunchAgent |
| `~/.local/bin/ay-gateway` | the binary |
| `~/Library/Logs/ay-gateway/` | service logs |
| `~/.local/share/ay-gateway/` | the plugin directory, including its `.shadow` copies |
| `~/Downloads/ay-gateway/` | the downloaded archive and extracted files |
| `$TMPDIR/ay-pluginhost/` | a plugin probe cache, only present if you used plugins |

These are kept, because they hold your data. Delete them yourself for a clean slate:

- `~/.config/ay-gateway/`: the config with your client keys, and `static/management.html`, the
  management panel the gateway downloads next to it.
- `~/.ay-gateway/`: the auth dir with your signed-in credentials and `kv.db`. Removing it signs
  every account out of the gateway; the accounts themselves are untouched.

## Permissions and sudo

A per-user install needs no `sudo` and no admin rights. The gateway listens on `127.0.0.1:8317`,
a port above 1023, and writes only under your home directory and the system temp directory.

`sudo` would only come in if you choose to:

- install into `/usr/local/bin` or another root-owned directory
- bind a port below 1024, for example 443 with TLS

Never run the gateway as root, with `sudo` or from a LaunchDaemon. It would create root-owned files
in your auth dir and config that the normal service then cannot read or update, and it loads
plugins, which are native code, into a root process. If you need a low port, keep the gateway on a
high port and put a reverse proxy or a port forward in front of it.

## Troubleshooting

**Port 8317 is already in use.** The log says `failed to start HTTP server: listen tcp
127.0.0.1:8317: bind: address already in use` (a line saying the server started appears right
before it; ignore that one). See who holds the port, then stop it or change `server.port`:

```sh
lsof -nP -iTCP:8317 -sTCP:LISTEN
```

Under launchd a failing start is retried every `ThrottleInterval` seconds, so the log repeats.

**Gatekeeper blocks the binary.** A binary downloaded through a browser is quarantined and, being
unsigned by an Apple developer ID, macOS refuses it or stalls on the first run. Check with
`xattr -l ~/.local/bin/ay-gateway`; if `com.apple.quarantine` is listed, run
`xattr -d com.apple.quarantine ~/.local/bin/ay-gateway`. Building from source or using `curl` never
sets the flag. Do not disable Gatekeeper system wide.

**A plugin is refused.** A plugin that fails to load is skipped and the gateway keeps running. Look
for `pluginhost: failed to load plugin <id> from <path>` in the log. Common causes:
`plugin ABI version <n> is not supported` (the plugin was built for another ABI, rebuild it against
this release), `slice is not valid mach-o file` or an architecture mismatch (a Linux `.so` or the
wrong CPU), and a file name that is not `<id>.dylib` or `<id>-v<version>.dylib`. The plugin must
also be enabled under `plugins.configs.<id>.enabled`.

**The gateway refuses to start with `required plugins are not active`.** `plugins.require` lists
plugin IDs that must load and be active; the process exits with status 1 if one is missing. Fix the
plugin file or its `enabled` flag, or remove the ID from `plugins.require`.

**A login does not complete.** The OAuth callback goes to a local port on this Mac. If the port is
taken, pass `-oauth-callback-port <port>`. If no browser opens, add `-no-browser` and open the
printed URL yourself; on a headless Mac use `-codex-device-login` for Codex. Behind a proxy use
`-login-proxy`. Run the login as your normal user, never with `sudo`.

**`/v1/models` returns an empty list.** The gateway is up but has no credentials. Sign in or add an
API key, then ask again.

**It works in a terminal but not as a service.** The service has no shell profile, so `PATH`,
`HTTPS_PROXY` and similar variables are missing. Add them under an `EnvironmentVariables` key in
the plist, then `bootout` and `bootstrap` again. Also check that nothing the service reads lives on
an external volume.

The gateway also makes outbound requests at startup: model catalog refreshes, a download of the
management panel from GitHub, and provider client version lookups. A machine with no internet
still serves requests, with warnings in the log. `management.disable-control-panel: true` skips the
panel download, and `-local-model` prefers the embedded model catalogs.

## Build and test

All commands run from the repository root. Timings are from an Apple silicon Mac with a warm Go
cache. The first run after a clone also downloads modules and compiles everything, which takes several minutes.

| Command | Time | Notes |
| --- | --- | --- |
| `go build ./cmd/server` | seconds | needs a C compiler for plugin support |
| `go vet ./...` | under 20 s | |
| `go test ./...` | about 1.5 min | 112 packages pass, 27 have no tests |
| `go test -race ./...` | 2.5 to 4 min | same packages, slower on a busy or cold machine |

The tests need no credentials, Docker or internet access; they pass with outbound traffic blocked.

The example modules under `examples/` are separate Go modules, so `./...` at the root does not
cover them. Run their tests from inside each one:

```sh
for d in examples/realtime-openai-go examples/plugin/executor/go \
  examples/plugin/request-lifecycle/go examples/plugin/claude-web-search-router/go; do
  (cd "$d" && go test ./...)
done
```

This takes a few seconds once the modules are cached. The C and Rust plugin examples are built with
`make -C examples/plugin build` and need `cmake` and `cargo`; they have no tests of their own.
The Go ones build with `go build -buildmode=c-shared` inside their `go/` directory.

Some tests listen on loopback ports and write to temporary directories. They pick free ports and
clean up after themselves.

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

Other useful flags: `-tui` opens a terminal management UI, `-login-proxy` routes an OAuth login
through a proxy, `-local-model` uses the embedded model catalogs. Run `ay-gateway -h` for
the full list.

A Dockerfile and `docker-compose.yml` are included. The compose file mounts `config.yaml`,
the auth directory, logs and plugins. They are not part of the macOS install above.

## Plugins

Plugins are shared libraries loaded at startup. A plugin exports one C entry point,
`ay_plugin_init`, and talks to the host through the ABI in `sdk/pluginabi` (ABI version 1). Plugins
can add executors, auth providers, request and response translators, schedulers, management routes
and CLI commands.

Enable them in the config:

```yaml
plugins:
  enabled: true
  dir: "~/.local/share/ay-gateway/plugins"
  configs:
    my-plugin:
      enabled: true
  require: []   # plugin IDs that must be active, or the gateway refuses to start
```

What the gateway reads on macOS, in this order:

1. `<plugins.dir>/darwin/<arch>/*.dylib`, where `<arch>` is `arm64` or `amd64`
2. `<plugins.dir>/*.dylib`

Only regular files directly inside those two directories count; there is no recursion. A file
named `<id>.dylib` or `<id>-v<version>.dylib` defines plugin `<id>`. If one ID has several files,
the highest version wins (a versioned file beats an unversioned one, and a version pinned in
`plugins.configs.<id>.store.version` beats both). On a tie the architecture directory wins. After a
plugin loads, the host deletes the other files of the same ID it did not pick, so keep one copy of
each plugin. `plugins.dir` accepts `~` and absolute paths. A relative path is resolved against the
working directory of the process. If it is unset, the default is `plugins`.

A plugin only runs when `plugins.enabled` is true and `plugins.configs.<id>.enabled` is true. The
host copies each plugin into `<plugins.dir>/.shadow/` before loading it, so the directory must be
writable, and keeps a probe cache under `$TMPDIR/ay-pluginhost`.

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
- [docs/mcp-server.md](docs/mcp-server.md): MCP tools and the management routes they call

## MCP server

The gateway serves its management API as an MCP server at `/mcp`, so an agent (Claude Code,
Codex, Antigravity or any MCP client with streamable HTTP) can run it: read config and
credentials, change settings, add keys, start logins, manage plugins, read logs. It is on
whenever the management API is on, and uses the same key and the same localhost rule.

Enable it by setting a management key in the config:

```yaml
management:
  secret-key: "<long random string>"
  # allow-remote: true   # only for a gateway you reach over the network
```

The gateway hashes the key on start. Without `allow-remote`, `/mcp` answers only on
localhost (403 otherwise). For a remote gateway, set `allow-remote: true` and put TLS in front
(`server.tls` or a reverse proxy): the key travels in a header on every call.

### Connect a client

Use `http://127.0.0.1:8317/mcp` for a local gateway, or your gateway's HTTPS URL. Every client
sends the key as `Authorization: Bearer <key>`.

Claude Code:

```sh
claude mcp add --transport http --scope user ay-gateway http://127.0.0.1:8317/mcp \
  --header "Authorization: Bearer $AY_GATEWAY_MANAGEMENT_KEY"
```

The header value is stored in Claude Code's config in clear.

Codex reads the key from an environment variable at start:

```sh
codex mcp add ay-gateway --url http://127.0.0.1:8317/mcp \
  --bearer-token-env-var AY_GATEWAY_MANAGEMENT_KEY
```

which writes to `~/.codex/config.toml`:

```toml
[mcp_servers.ay-gateway]
url = "http://127.0.0.1:8317/mcp"
bearer_token_env_var = "AY_GATEWAY_MANAGEMENT_KEY"
```

Antigravity, in `~/.gemini/config/mcp_config.json` (syntax from Antigravity's MCP docs, not
tested here):

```json
{
  "mcpServers": {
    "ay-gateway": {
      "serverUrl": "http://127.0.0.1:8317/mcp",
      "headers": { "Authorization": "Bearer <management key>" }
    }
  }
}
```

or `agy mcp add --type http -H "Authorization: Bearer <management key>" ay-gateway http://127.0.0.1:8317/mcp`.

### Tools

Reads (`readOnlyHint`): `status`, `config_get`, `config_yaml_get`, `api_keys_list`,
`provider_keys_list`, `credentials_list`, `credential_models`, `login_status`, `plugins_list`,
`plugin_config_get`, `plugin_store_list`, `quota_get`, `account_usage`, `account_info`,
`routing_get`, `models_list`, `usage_get`, `logs_tail`, `request_error_logs`, `request_log_get`.

Writes: `config_set`, `config_delete`, `config_yaml_set`, `api_key_add`, `api_key_remove`,
`provider_key_add`, `provider_key_update`, `provider_key_delete`, `credential_set_status`,
`credential_set_fields`, `credential_refresh`, `credential_verify`, `credential_upload`,
`credential_delete`, `login_start`, `login_callback`, `login_cancel`, `plugin_set_enabled`,
`plugin_config_set`, `plugin_install`, `plugin_delete`, `quota_reset`, `routing_set`,
`models_refresh`, `usage_queue_pop`, `logs_clear`, `management_request`. Deletes and overwrites
carry `destructiveHint`, so clients can ask before running them.

`config_set` takes a path in the v8 config tree (`observability/logs/debug`,
`routing/retry/request-retry`) and a JSON value, then saves and hot reloads like the
management API. `management_request` reaches any other management route.
`account_usage` (Claude plan usage) and `account_info` (Copilot plan, Codex plan, Console
credit) read provider facts from fixed URLs and only let the agent choose the login. The generic
`api-call` route is deliberately not exposed: it sends a stored token to a URL the caller picks,
which a prompt injection could abuse.
The routes behind each tool are in [docs/mcp-server.md](docs/mcp-server.md).

### Security

- The management key is an admin key: whoever holds it controls the gateway through `/mcp`
  exactly as through `/v0` and `/v8/management`. Five wrong keys ban the client IP for 30
  minutes.
- Tool output never carries secrets in clear. API keys, client keys, tokens, cookies, the
  secret-key hash, header values, proxy passwords and secret-looking plugin fields are masked
  (`sk-...abcd`), and every secret in the config file is scrubbed from log text too. Emails in
  credential listings are shown.
- Write tools accept secrets as input and refuse masked values, so an agent can't save a mask
  over a real key.
- Credential download and the upstream `api-call` route are not exposed: one returns raw
  tokens, the other sends a stored credential to any URL.
- `/mcp` requests are never written to the request log.

## Versioning

ay-gateway follows semantic versioning, starting at 0.1.0. The Go module path is
`github.com/tanguc/ay-gateway`. Release builds set the version with
`-ldflags "-X main.Version=<version>"`; the binary prints it at startup and with `-h`.

Upgrading from 0.1: see [docs/migration-0.2.md](docs/migration-0.2.md).

## License

MIT. See [LICENSE](LICENSE).
