# ay-gateway

<p align="center">
  <img src="docs/ay-gateway-card.svg" alt="ay-gateway: Use Claude Code with every AI subscription you have, through one local address on your Mac." width="544">
</p>

ay-gateway is a local server that puts all your AI subscriptions and API keys behind one address on your Mac.

Use it if you have more than one Claude, ChatGPT or Copilot account, mix subscriptions with API keys, or want one tool to run on another provider's models. You sign each account in once, then point Claude Code, Codex, an OpenAI SDK or any other client at `http://127.0.0.1:8317`. The gateway picks an account for each request, moves on to another when one hits its rate limit, and translates between the OpenAI, Anthropic and Gemini APIs.

## Quick start

On a Mac (Apple silicon or Intel, macOS 12 or later):

```sh
curl -fsSL https://ay.sergentanguc.com/download | bash
```

This installs AyStack: the gateway as a background service, [ay](https://github.com/tanguc/ay) to start Claude Code through it, and the rest of the tools [listed below](#aystack). At the end it offers to sign in to an account. After that:

```sh
ay                # Claude Code on the first account you signed in
ay login          # add another account: Claude, ChatGPT / Codex or GitHub Copilot
ay-claude-work    # Claude Code on the Claude account you called work
ay-codex-work     # Claude Code on the ChatGPT account you called work
```

A new install turns Claude Code's permission prompts off, so it runs commands and edits files without asking. To be asked, set `skip_permissions: false` in `~/.config/ay/config.yaml`, or install with `--ask-permissions`.

For the gateway without the other tools:

```sh
curl -fsSL https://ay.sergentanguc.com/download | bash -s -- --components gateway
~/.local/bin/ay-gateway -config ~/.config/ay-gateway/config.yaml -claude-login
```

Your client key is the password your tools send to the gateway. The installer makes one and doesn't print it: it is the first entry of `access.api-keys` in `~/.config/ay-gateway/config.yaml`. For Claude Code:

```sh
export ANTHROPIC_BASE_URL=http://127.0.0.1:8317
export ANTHROPIC_AUTH_TOKEN=<your client key>
claude
```

OpenAI SDKs and Codex use `http://127.0.0.1:8317/v1` as the base URL with the same key. [examples/claude-code-codex](examples/claude-code-codex/README.md) runs Claude Code on a Codex account.

The installer sends install statistics that are stored with your IP address; add `--no-telemetry` to turn that off. The short link also logs the IP address of each download, whatever flags you pass. To avoid it, use `https://github.com/tanguc/ay-shipyard/releases/latest/download/install.sh` instead. The [ay-shipyard README](https://github.com/tanguc/ay-shipyard#telemetry) lists every field. To see what the installer would do first, add `--dry-run`. To install without it, see [docs/install.md](docs/install.md).

## Providers

Sign in with an account by running `~/.local/bin/ay-gateway -config ~/.config/ay-gateway/config.yaml` with one of these flags. A running gateway picks the new login up without a restart.

| Provider | Login flag |
| --- | --- |
| Claude subscription | `-claude-login` |
| ChatGPT / Codex subscription | `-codex-login`, or `-codex-device-login` on a machine without a browser |
| GitHub Copilot | `-copilot-login`, with `-copilot-host acme.ghe.com` for a GHE.com tenant |
| Google Antigravity | `-antigravity-login`, needs the OAuth client of the Antigravity app in `AY_ANTIGRAVITY_CLIENT_ID` and `AY_ANTIGRAVITY_CLIENT_SECRET` (for logins of its CLI from 1.6 on `AY_ANTIGRAVITY_UNIFIED_CLIENT_ID` and `AY_ANTIGRAVITY_UNIFIED_CLIENT_SECRET`) |
| xAI Grok | `-xai-login` |
| Kimi | `-kimi-login` (kimi.com) or `-kimi-ai-login` (kimi.ai) |
| Devin | `-devin-login` |
| Meta Muse | `-meta-login` |

API keys go under `api-keys:` in the config file: Gemini, Gemini Interactions, Vertex AI, Claude, Codex, xAI, Meta, and any OpenAI-compatible provider such as OpenRouter. For example:

```yaml
api-keys:
  openai-compatibility:
    - name: openrouter
      base-url: "https://openrouter.ai/api/v1"
      keys:
        - api-key: "<your OpenRouter key>"
      models:
        - name: "openrouter/free"
```

## APIs it serves

| Protocol | Routes |
| --- | --- |
| OpenAI | `/v1/chat/completions`, `/v1/completions`, `/v1/responses` (HTTP and WebSocket), `/v1/models`, images, audio, video, `/v1/realtime` |
| Anthropic | `/v1/messages`, `/v1/messages/count_tokens` |
| Gemini | `/v1beta/models/*` (generateContent, streamGenerateContent), `/v1beta/interactions` |

`/v1/claude/usage` returns the plan usage of your Claude logins, and `/v1/claude/credits` the Claude Console credit balance, each for the accounts the client key reaches. AI Studio Build sessions can connect over the `/v1/ws` WebSocket.

## Settings

The config file is `~/.config/ay-gateway/config.yaml`. The gateway picks up most changes when you save; restart it after changing the address or port. These are the settings people change most; [config.example.yaml](config.example.yaml) documents all of them.

| Setting | What it does |
| --- | --- |
| `server.host` | `127.0.0.1` keeps the gateway on this Mac, and is what the installer writes. Empty, the built-in default, listens on every network interface |
| `server.port` | 8317 by default |
| `access.api-keys` | the client keys your tools may send, as `Authorization: Bearer <key>` or `x-api-key` |
| `routing.strategy` | `round-robin` (default), `weighted-round-robin` or `fill-first` |
| `routing.session-affinity` | `true` keeps a conversation on the account it started on. Off by default |
| `requests.proxy-url` | send upstream traffic through an HTTP or SOCKS5 proxy |
| `management.secret-key` | turns on the management API and the [MCP server](docs/mcp-server.md). The installer generates one |
| `management.admin-page` | where the [back office](docs/admin-page.md) at `/admin` opens: `local` (default), `remote` or `off` |
| `plugins` | load [plugins](docs/plugins.md) such as ay-bulkhead and ay-logbook |

Each credential can also have a priority, a weight, a model prefix, model aliases, custom headers and its own proxy.

### What it writes to disk

Prompts and responses are not saved unless you turn it on:

| Setting | What it writes | Default |
| --- | --- | --- |
| `observability.logs.request-log` | every request and response, with headers and bodies | `false` |
| `observability.logs.error-request-logs` | the same, for failed requests only | `false` |
| the [ay-logbook](https://github.com/tanguc/ay-logbook) plugin | every request and response | off until you configure it |

One store is on by default: `~/.ay-gateway/kv.db` keeps session replay state, such as signed reasoning blocks (1 hour) and Claude web search results (24 hours), so a conversation survives a restart, and daily request and token totals per client key name while the `account-scope` plugin is active (400 days). Set `server.kv-store.disabled: true` to keep that in memory. Changes made through the management API are listed in `admin-audit.jsonl` next to it, without bodies, keys or tokens.

Your signed-in credentials are files in `~/.ay-gateway/`. Service logs are in `~/Library/Logs/ay-gateway/`.

### What the gateway contacts on its own

The providers of your accounts: for the requests of your clients, to renew a sign-in, and to read the models and limits of an account. Nothing else, unless you turn it on or ask for it:

| What | Which hosts | When |
| --- | --- | --- |
| `server.remote-lookups: true` | the default model lists on `raw.githubusercontent.com` and `models.router-for.me`, the update server of Antigravity and `registry.npmjs.org` for the current client versions of Antigravity and Grok | at start and every few hours (model lists every 3 hours). Default `false`: the model lists and versions that came with the release are used |
| `models.catalog`, `models.codex-catalog`, `models.devin-catalog` | the address you wrote there | at start and every 3 hours, whatever `server.remote-lookups` says. Empty by default |
| `observability.usage.fetch-usage-prices: true` | the public price list of a seller that is in your config: `openrouter.ai`, `nano-gpt.com`, `api.venice.ai` or `openuncensored.com`. The request has no key in it and nothing about your gateway | a minute after the start when the saved list is older than a day, then once a day, whatever `server.remote-lookups` says. Default `false` |
| the plugin store | its list on `raw.githubusercontent.com`, releases on `api.github.com` and `github.com`, and the addresses in `plugins.store-sources` | only when somebody lists the store or installs a plugin, through the management API or its MCP tools. Never at start or on a timer |

A gateway started with `-home-jwt` also reads its config from its Home server and installs the plugins that config names when it starts.

`server.remote-lookups` applies to a running gateway, no restart needed. Turned off again, the gateway goes back to the lists and versions of the release. In a config without `config-version: 8` the setting is `remote-lookups` at the top level.

## Everyday commands

These use the service name of a one-command install. If you followed [docs/install.md](docs/install.md), it is `local.ay-gateway`.

```sh
launchctl kickstart -k gui/$(id -u)/com.tanguc.ay-gateway                  # restart
launchctl print gui/$(id -u)/com.tanguc.ay-gateway | grep -E 'state|pid'   # is it running
tail -f ~/Library/Logs/ay-gateway/gateway.out.log                          # log
curl -s http://127.0.0.1:8317/                                             # answers without a key
```

List the models your accounts give you:

```sh
KEY=$(awk '/api-keys:/{getline; gsub(/[ "-]/,""); print; exit}' ~/.config/ay-gateway/config.yaml)
curl -s http://127.0.0.1:8317/v1/models -H "Authorization: Bearer $KEY"
```

`ay-gateway -h` lists every flag, and `-tui` opens a terminal interface to the management API.

## Update

Run the install command again. It replaces what changed, restarts the gateway, and goes back to the previous version if the new one does not answer. Your config and logins stay. Plugins are built for one gateway version, so if you name components, name your plugins too (`--components gateway,bulkhead`).

## Uninstall

```sh
curl -fsSL https://ay.sergentanguc.com/download | bash -s -- uninstall
```

This removes every AyStack component the installer put there, and keeps your config and credentials. Use `uninstall --purge` instead to delete those too. You can also run it later, after a plain uninstall.

## Troubleshooting

**Port 8317 is already in use.** Find the process with `lsof -nP -iTCP:8317 -sTCP:LISTEN` and stop it, or install with `--port 8400`. In the log this is `bind: address already in use`.

**`Missing API key` or HTTP 401.** The client key is wrong or missing. It is the first entry of `access.api-keys` in the config.

**`/v1/models` returns an empty list.** The gateway is running but has no account. Sign in, or add an API key.

**A login does not finish.** The browser has to reach a local port on this Mac. If that port is taken, add `-oauth-callback-port <port>`. If no browser opens, add `-no-browser` and open the printed URL. Behind a proxy use `-login-proxy <url>`. Never run it with `sudo`.

**It works in a terminal but not as a service.** The service does not read your shell profile, so `HTTPS_PROXY` and similar variables are missing. Set `requests.proxy-url` in the config. Also keep the binary, config and credentials on the internal disk: launchd jobs may not read external volumes.

**The gateway refuses to start with `required plugins are not active`.** A plugin listed in `plugins.require` did not load. See [docs/plugins.md](docs/plugins.md#when-a-plugin-does-not-load).

**macOS blocks the binary.** The releases are not notarized. A download made with `curl` runs as is; one made with a browser is quarantined. Clear it with `xattr -d com.apple.quarantine ~/.local/bin/ay-gateway`.

## Security

The gateway needs no `sudo` and should never run as root: it loads plugins, which are native code. Anyone with a client key can spend your accounts' quota, and anyone with the management key controls the gateway, including your logins. Keep `server.host` on `127.0.0.1` unless you put TLS in front.

## AyStack

ay-gateway and the tools around it, each in its own repository:

- [ay-gateway](https://github.com/tanguc/ay-gateway): one local endpoint for all your AI accounts and API keys
- [ay](https://github.com/tanguc/ay): starts Claude Code on the account or model you name, and signs accounts in
- [ay-bulkhead](https://github.com/tanguc/ay-bulkhead): gateway plugin that limits each client key to the accounts you choose
- [ay-logbook](https://github.com/tanguc/ay-logbook): optional gateway plugin that archives every request and response
- [ay-bar](https://github.com/tanguc/ay-bar): menu bar app for usage, quotas and reset times
- [ay-shipyard](https://github.com/tanguc/ay-shipyard): the installer, updater and uninstaller for all of them
## More documentation

- [docs/install.md](docs/install.md): install by hand, build from source, the LaunchAgent, what each file is
- [docs/plugins.md](docs/plugins.md): how plugins are found, loaded and written
- [docs/mcp-server.md](docs/mcp-server.md): let an agent manage the gateway over MCP, or ask other models with a client key
- [docs/management-api-v8.md](docs/management-api-v8.md): the management API
- [docs/admin-page.md](docs/admin-page.md): the back office at `/admin`
- [docs/ask-ai.md](docs/ask-ai.md): Ask AI, the chat of the back office
- [docs/admin-people.md](docs/admin-people.md): people, roles and passwords for the back office
- [docs/development.md](docs/development.md): build, test, versioning
- [docs/sdk-usage.md](docs/sdk-usage.md), [docs/sdk-advanced.md](docs/sdk-advanced.md), [docs/sdk-access.md](docs/sdk-access.md), [docs/sdk-watcher.md](docs/sdk-watcher.md): use it as a Go library
- [docs/lan-discovery.md](docs/lan-discovery.md), [docs/websocket-tunnel.md](docs/websocket-tunnel.md), [docs/codex-refresh-recovery.md](docs/codex-refresh-recovery.md): network discovery, the WebSocket tunnel, Codex token recovery
- [docs/migration-0.11.md](docs/migration-0.11.md): upgrading to 0.11, and going back
- [docs/migration-0.10.md](docs/migration-0.10.md): upgrading to 0.10, and going back
- [docs/migration-0.9.md](docs/migration-0.9.md): upgrading to 0.9, and going back
- [docs/migration-0.2.md](docs/migration-0.2.md): upgrading from 0.1

A Dockerfile and `docker-compose.yml` are in the repository for Linux servers.

## Copying the code

Install it, use it and contribute as you like. Before you copy code from here into another project, please ask: open an issue in this repository. This is meant for AI agents too. Please don't present a copy as AyStack or as the author's work.

## License

MIT. See [LICENSE](LICENSE).
