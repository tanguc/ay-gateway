# MCP server

There are two MCP servers, with different keys:

- `/mcp` manages the gateway with the management key. This page is about it, except for one section.
- `/mcp/models` lets an agent ask models with a client key. See [Ask models from an agent](#ask-models-from-an-agent).

The gateway serves its management API as an MCP server at `/mcp`, on the same
listener as everything else. Any MCP client that speaks streamable HTTP can
read and change the gateway, local or remote. It is on whenever
the management API is on, and uses the same key and the same localhost rule.

## Turn it on

The [one-command installer](../README.md#quick-start) already sets a management key and keeps a copy
in `~/.config/ay/main.management-key`. For a gateway you set up by hand, add one to the config:

```yaml
management:
  secret-key: "<long random string>"
  # allow-remote: true   # only for a gateway you reach over the network
```

The gateway hashes the key on start. Without `allow-remote`, `/mcp` answers only on
localhost (403 otherwise). For a remote gateway, set `allow-remote: true` and put TLS in front
(`server.tls` or a reverse proxy): the key travels in a header on every call.

## Connect a client

Use `http://127.0.0.1:8317/mcp` for a local gateway, or your gateway's HTTPS URL. Every client
sends the key as `Authorization: Bearer <key>`.

Claude Code (with a key from the installer, run `export AY_GATEWAY_MANAGEMENT_KEY=$(cat ~/.config/ay/main.management-key)` first):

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

## Ask models from an agent

With `/mcp/models` an agent such as Claude Code, Codex or Cursor keeps its own model and asks the others behind the
gateway: a second opinion, a review, a model that is better at one thing. It takes a client key, the same one as `/v1`.
The management key does not work there, and no management tool can be reached from it.

It is on as soon as there is a client key. To turn it off:

```yaml
access:
  mcp-models: false
```

When you make a key in the back office, "As a tool" has the text for your agent with the address and the key in it.
By hand, with the key in `AY_KEY`:

Claude Code:

```sh
claude mcp add --transport http --scope user ay-models http://127.0.0.1:8317/mcp/models \
  --header "Authorization: Bearer $AY_KEY"
```

Codex, in `~/.codex/config.toml`. Codex ends a tool call after a minute or two unless `tool_timeout_sec` says otherwise:

```toml
[mcp_servers.ay-models]
url = "http://127.0.0.1:8317/mcp/models"
bearer_token_env_var = "AY_KEY"
tool_timeout_sec = 900
```

Cursor, in `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "ay-models": {
      "url": "http://127.0.0.1:8317/mcp/models",
      "headers": { "Authorization": "Bearer <client key>" }
    }
  }
}
```

Any other client works that speaks streamable HTTP and sends the key as `Authorization: Bearer` or `X-Api-Key`.

### Tools

`list_models` lists the models the key can use, one line each: context size, longest answer, whether it takes images,
and the price. `search` keeps the names with all of its words in them. When several sellers have a model, the price is
that of the cheapest one.

`compare_prices` finds the cheapest seller of a model, see [Compare prices](#compare-prices). Here it has only the models
this key can use, and says nothing of the accounts behind them.

`ask_model` asks one of them.

| Argument | Meaning |
| --- | --- |
| `model` | Name from `list_models`. Required for a new conversation |
| `prompt` | The question, with everything the model needs to know. It sees nothing of the agent's own conversation |
| `system` | Instructions, only with the first question |
| `images` | Up to 20, each an https URL or base64. PNG, JPEG, GIF or WebP. Gemini models take base64 only |
| `max_tokens` | Longest answer. For most models the thinking counts too |
| `effort` | `none`, `minimal`, `low`, `medium`, `high`, `xhigh` or `max`, as far as the model has it |
| `conversation_id` | Goes on with an earlier answer |
| `commands` | `true` lets the model ask for commands and files, see below |
| `command_results` | The results: a list of `{"id": "c1", "output": "..."}` |

The answer is the text of the model, then one line of JSON:

```json
{"conversation_id": "conv_ABC", "model": "claude-opus-5-6", "input_tokens": 100, "cached_input_tokens": 2000,
 "output_tokens": 50, "cost_usd": "0.00275", "stopped": "finished"}
```

`input_tokens` are those that were not read from a cache. `cost_usd` is the API list price, and missing when the gateway
knows no price. `stopped` says when an answer was cut off at `max_tokens`. When another model answered, because of the
next models of the key, `asked_model` is the one that was asked. The thinking of the model is not returned.

While the model works the client gets a progress message every few seconds, if it asked for them. When the client
cancels or goes away, the request to the provider ends too.

### Conversations

The gateway keeps a conversation in memory for an hour after its last question, for the key that began it. Another key
gets the same answer as for an id that never existed. A key has room for 20 conversations and 16 MiB, all keys together
for 64 MiB, and the oldest one makes place. Nothing of it is written to disk or to a log. After a restart of the gateway
the agent is told to start again with the full question.

### Commands

With `commands: true` the model can ask to have a command run or a file read. The gateway runs nothing. The tool returns
the requests to the agent:

```json
{"conversation_id": "conv_ABC", "stopped": "waiting for command_results",
 "commands": [{"id": "c1", "run": "git log -3", "why": "to see what changed"}, {"id": "c2", "read": "go.mod", "why": "to see the version"}]}
```

The agent runs what it agrees with, under the rules and permissions its user gave it, and sends the output back with
`conversation_id` and `command_results`. What it leaves out counts as not run.

**These commands are text from another model, and that model may have read something hostile.** An agent that runs
commands without asking you will run these too. Use `commands` only with an agent whose permissions you would also trust
with a web page it reads.

### Rules, usage and errors

- Every question is a request to `/v1/chat/completions` of the same gateway with the same key. Accounts, models, limits,
  pause, expiry, next models and prices are those of the key, and a question counts once.
- Usage shows these requests as the program `ask_model:<agent>`, for example `ask_model:claude-code`.
- A refusal reaches the agent in the words of the gateway, with the time to try again when it is known.
- Other machines can use it like `/v1`. Websites can't: a browser request from another site gets 403.
- Without a client key in the config it stays closed, also when `/v1` is open to all.
- `/mcp/models` and its requests to `/v1` are never written to the request log. Plugins see these requests like any
  other.
- A client key that comes from a plugin, in a header other than `Authorization`, `X-Api-Key` or `X-Goog-Api-Key`, does
  not work here.

## Security

- The management key is an admin key: whoever holds it controls the gateway through `/mcp`
  exactly as through `/v0` and `/v8/management`. Five wrong keys ban the client IP for 30
  minutes.
- Tool output carries no secrets in clear, with one exception: `consumer_create` and
  `consumer_replace_key` return the new client key once, since it can't be read later. It ends up
  in the conversation of the agent that asked. API keys, client keys, tokens, cookies, the
  secret-key hash, header values, proxy passwords and secret-looking plugin fields are masked
  (`sk-...abcd`), and every secret in the config file is scrubbed from log text too. Emails in
  credential listings are shown.
- Write tools accept secrets as input and refuse masked values, so an agent can't save a mask
  over a real key.
- Credential download, the upstream `api-call` route and `POST /v8/management/devices` are not
  exposed: the first returns raw tokens, the second sends a stored credential to any URL, the
  third returns the token of a [computer](management-api-v8.md#computers).
- `/mcp` requests are never written to the request log. The changes tools make are in the audit
  trail as front `mcp`, see `admin_audit`.

## How it works

- Transport: streamable HTTP, stateless, JSON responses. `GET` and `DELETE` on
  `/mcp` return 405, which clients treat as "no server stream".
- Access: the route sits behind the management middleware. Same key
  (`Authorization: Bearer <key>` or `X-Management-Key`), same localhost rule
  unless `management.allow-remote` is true, same failed-attempt ban, and 404
  when management is off or Home mode is on.
- Each tool runs the listed management routes in-process through the gateway
  router, with the caller's key and client address. Validation, saving and hot
  reload are those of the management API.
- Output is masked: API keys, client keys, tokens, cookies, the secret-key hash,
  header values, proxy passwords and secret-looking plugin fields come back as
  `sk-...abcd` or `****`. Every secret value in the config file is also scrubbed
  from free text such as logs. Emails in credential listings are kept.
- Comments of the config file are masked too, since they can hold settings that were switched off
  and the `managed-keys` block an older version turned into one.
- Write tools refuse masked values, so a read-modify-write can't overwrite a real
  key with its mask.
- Requests to `/mcp` are never written to the request log.

## Tools

| Tool | Kind | Management routes |
| --- | --- | --- |
| `status` | read | `GET /v8/management/server/server-id`, `GET /v8/management/server/latest-version`, `GET /v8/management/observability/requests/in-flight` |
| `config_get` | read | `GET /v8/management/config`, `GET /v8/management/config/*path` |
| `config_yaml_get` | read | `GET /v8/management/config.yaml` |
| `config_set` | write, destructive | `PUT /v8/management/config/*path`, `PATCH /v8/management/config/*path`, `PUT /v8/management/config`, `PATCH /v8/management/config` |
| `config_delete` | write, destructive | `DELETE /v8/management/config/*path` |
| `config_yaml_set` | write, destructive | `PUT /v8/management/config.yaml` |
| `api_keys_list` | read | `GET /v0/management/api-keys` |
| `api_key_add` | write | `PATCH /v0/management/api-keys` |
| `api_key_remove` | write, destructive | `DELETE /v0/management/api-keys` |
| `provider_keys_list` | read | `GET /v0/management/{gemini,interactions,claude,codex,xai,meta,vertex}-api-key`, `GET /v0/management/openai-compatibility` |
| `provider_key_add` | write | `GET + PUT /v0/management/<provider route>` |
| `provider_key_update` | write, destructive | `PATCH /v0/management/<provider route>` |
| `provider_key_delete` | write, destructive | `DELETE /v0/management/<provider route>` |
| `credentials_list` | read | `GET /v8/management/credentials` |
| `credential_models` | read | `GET /v8/management/credentials/models` |
| `credential_set_status` | write | `PATCH /v8/management/credentials/status` |
| `credential_set_fields` | write, destructive | `PATCH /v8/management/credentials/fields` |
| `credential_refresh` | write | `POST /v8/management/credentials/refresh` |
| `credential_verify` | write | `POST /v8/management/credentials/verify` |
| `credential_upload` | write, destructive | `POST /v8/management/credentials?name=` |
| `credential_delete` | write, destructive | `DELETE /v8/management/credentials` |
| `login_start` | write | `GET /v8/management/oauth/auth-url`, `POST /v8/management/oauth/auth-url` |
| `login_status` | read | `GET /v8/management/oauth/status` |
| `login_callback` | write | `POST /v8/management/oauth/callback` |
| `login_cancel` | write, destructive | `DELETE /v8/management/oauth/session` |
| `plugins_list` | read | `GET /v8/management/plugins` |
| `plugin_set_enabled` | write | `PATCH /v0/management/plugins/:id/enabled` |
| `plugin_config_get` | read | `GET /v0/management/plugins/:id/config` |
| `plugin_config_set` | write, destructive | `PATCH /v0/management/plugins/:id/config`, `PUT /v0/management/plugins/:id/config` |
| `plugin_store_list` | read | `GET /v8/management/plugins/store` |
| `plugin_install` | write, destructive | `POST /v8/management/plugins/store/:id/install` |
| `plugin_delete` | write, destructive | `DELETE /v8/management/plugins/:id` |
| `quota_get` | read | `GET /v0/management/quota/providers`, `POST /v0/management/quota/fetch`, `GET /v8/management/plugins/:id/quota` |
| `account_usage` | read | `GET /v0/management/account-usage` |
| `account_info` | read | `GET /v0/management/account-info` |
| `quota_reset` | write, destructive | `POST /v8/management/routing/cooldown/reset`, `POST /v0/management/quota/reset`, `DELETE /v8/management/plugins/:id/quota` |
| `routing_get` | read | `GET /v0/management/routing/strategy`, `GET /v8/management/config/routing` |
| `routing_set` | write | `PUT /v0/management/routing/strategy` |
| `models_list` | read | `GET /v8/management/routing/model-definitions/:channel` |
| `models_refresh` | write | `POST /v8/management/models/refresh` |
| `usage_get` | read | `GET /v8/management/observability/usage/api-keys` |
| `usage_queue_pop` | write, destructive | `GET /v8/management/observability/usage/queue` |
| `logs_tail` | read | `GET /v8/management/observability/logs` |
| `logs_clear` | write, destructive | `DELETE /v8/management/observability/logs` |
| `request_error_logs` | read | `GET /v8/management/observability/logs/errors`, `GET /v8/management/observability/logs/errors/:name` |
| `request_log_get` | read | `GET /v8/management/observability/logs/requests/:id` |
| `consumers_list` | read | `GET /v8/management/consumers` |
| `consumer_create` | write | `POST /v8/management/consumers` |
| `consumer_rename` | write | `PATCH /v8/management/consumers/:name` |
| `consumer_set_accounts` | write, destructive | `PUT /v8/management/consumers/:name/accounts` |
| `consumer_replace_key` | write, destructive | `POST /v8/management/consumers/:name/key` |
| `consumer_end_overlap` | write, destructive | `DELETE /v8/management/consumers/:name/overlap` |
| `consumer_set_rules` | write, destructive | `PATCH /v8/management/consumers/:name/rules` |
| `consumer_note` | write | `PUT /v8/management/consumers/:name/note` |
| `consumer_change_users` | write, destructive | `PATCH /v8/management/consumers/:name/users` |
| `consumer_set_usage_access` | write, destructive | `PUT /v8/management/consumers/:name/usage-access` |
| `unnamed_key_note` | write | `PUT /v8/management/unnamed-keys/:fingerprint/note` |
| `unnamed_key_set_usage_access` | write, destructive | `PUT /v8/management/unnamed-keys/:fingerprint/usage-access` |
| `consumer_who_answers` | read | `GET /v8/management/consumers/:name/answers` |
| `request_tries` | read | `GET /v8/management/observability/requests/tries` |
| `accounts_list` | read | `GET /v8/management/accounts` |
| `bought_key_change` | write, destructive | `PATCH /v8/management/bought-keys` |
| `consumer_undo_accounts` | write, destructive | `POST /v8/management/consumers/:name/undo` |
| `consumer_setup` | read | `GET /v8/management/consumers/:name/setup` |
| `consumer_use_template` | write, destructive | `PUT /v8/management/consumers/:name/template` |
| `consumer_detach_template` | write | `DELETE /v8/management/consumers/:name/template` |
| `key_templates_list` | read | `GET /v8/management/key-templates` |
| `key_template_create` | write | `POST /v8/management/key-templates` |
| `key_template_change` | write, destructive | `PATCH /v8/management/key-templates/:name` |
| `key_template_delete` | write, destructive | `DELETE /v8/management/key-templates/:name` |
| `config_file_check` | read | `GET /v8/management/config-file` |
| `config_file_put_back` | write, destructive | `POST /v8/management/config-file/put-back` |
| `config_versions_list` | read | `GET /v8/management/config-versions` |
| `config_version_diff` | read | `GET /v8/management/config-versions/:id` |
| `config_version_restore` | write, destructive | `POST /v8/management/config-versions/:id/restore` |
| `consumer_reset_counts` | write, destructive | `DELETE /v8/management/consumers/:name/counts` |
| `consumer_revoke` | write, destructive | `DELETE /v8/management/consumers/:name` |
| `unnamed_key_name` | write, destructive | `POST /v8/management/unnamed-keys/:fingerprint/consumer` |
| `unnamed_key_revoke` | write, destructive | `DELETE /v8/management/unnamed-keys/:fingerprint` |
| `consumer_usage` | read | `GET /v8/management/observability/usage/consumers` |
| `usage_stats` | read | `GET /v8/management/observability/usage/stats` |
| `usage_prices` | read | `GET /v8/management/observability/usage/prices` |
| `compare_prices` | read | `GET /v8/management/observability/usage/prices/compare` |
| `usage_apps` | read | `GET /v8/management/observability/usage/apps` |
| `app_name_set` | write | `PUT /v8/management/observability/usage/apps/:fingerprint` |
| `app_name_remove` | write | `DELETE /v8/management/observability/usage/apps/:fingerprint` |
| `usage_limits` | read | `GET /v8/management/observability/usage/limits` |
| `admin_audit` | read | `GET /v8/management/observability/audit` |
| `management_request` | write, destructive | `any /v0/management/* or /v8/management/* route except the blocked ones` |

Every tool carries MCP annotations: `readOnlyHint` on reads, `destructiveHint`
on deletes and overwrites, `idempotentHint` where repeating a call changes
nothing more, and `openWorldHint` when the gateway calls a provider or the
plugin store.

Resources: `ay-gateway://config` (the config file as masked YAML) and
`ay-gateway://guide` (a short usage guide for agents).

## Compare prices

`compare_prices` answers "who sells an uncensored DeepSeek for the least". Both MCP servers have it. It lists every seller
and model whose name has all words of `query`, the cheapest long session first:

```
A session of 1000000 new, 40000000 re-read and 300000 written tokens, the cheapest first. Prices are USD per million tokens, whatever the plan of an account.
seller | model to ask for | id at the seller | input, cached input, output | session USD | price from | context tokens | notes
acme-ai | acme/ds | deepseek-v4.1-uncensored | 0.1, 0.015, 0.2 | 0.76 | list of the seller, 5 h old | 1000000 | 
other-ai (api.example.com) | ds | ds-v4.1-uncensored | 0.33, 0.33, 1.32 | 13.926 | list of the seller, 5 h old | 1000000 | no price for re-read tokens, they count as new
```

| Argument | Meaning |
| --- | --- |
| `query` | Words of the model's name, in any order. Case, dots and dashes don't matter. Required |
| `new`, `reread`, `written` | Tokens of the session. Default 1000000, 40000000 and 300000 |
| `limit` | Number of lines. Default 50 |

The words are only compared. Sellers also call a model without censorship abliterated, heretic or unrestricted, so ask once
for each. For prices that keep themselves up to date switch on
[`fetch-usage-prices`](management-api-v8.md#price-lists-of-sellers). The other fields and the rules are those of
[the route behind it](management-api-v8.md#compare-sellers).

## Who answers a key

`consumer_who_answers` lists only the accounts the key can use, and
`unreachable_left_out` counts the others. `all: true` lists those too, and
`account` asks about a single one. The route behind it always lists all.

## Account usage and plan tools

`account_usage` and `account_info` answer "how much of the plan is left" without
giving the agent any way to send a token somewhere. The agent only picks which
login to ask (`auth_index` or `name` from `credentials_list`); every upstream
address is a constant in the gateway, and an invented argument such as a URL is
refused.

- `account_usage`: the 5-hour and weekly usage windows and the plan tier of each
  Claude login, read from Anthropic with the gateway's own token. It shares its
  code and one-minute cache with `GET /v1/claude/usage`. A login whose plan ended
  has `http_status` 403 and an `error` that says so. API key entries are not
  logins and are skipped.
  Fields without a value are left out, the route itself still has them.
- `account_info`: per login, from fixed sources. GitHub Copilot: plan and seat
  from `https://api.github.com/copilot_internal/user` (or the tenant's
  `api.<tenant>.ghe.com`), with the login's GitHub token. Codex: the ChatGPT plan
  type and subscription dates, read from the `id_token` the login stored, with no
  network call. Claude Console: the prepaid credit balance of each configured
  `claude-console` account, the same read as `GET /v1/claude/credits`. `provider`
  narrows to `copilot`, `codex` or `claude-console`.

Both tools are `readOnlyHint` and `openWorldHint`. Output carries emails, plan
facts and balances, never a token or cookie.

The generic `api-call` route is deliberately not exposed over MCP, and
`management_request` keeps refusing it. It sends a stored credential to a URL the
caller chooses, so a prompt injection in anything the agent reads could make it
send a login token to an attacker. These two tools cover the legitimate need
(plan and balance lookups) with the destination fixed.

## Routes without a dedicated tool

- Legacy v0 settings (`/debug`, `/logging-to-file`, `/request-retry`,
  `/max-retry-*`, `/proxy-url`, `/force-model-prefix`, `/ws-auth`,
  `/request-log`, `/quota-exceeded/*`, `/usage-statistics-enabled`,
  `/logs-max-total-size-mb`, `/error-logs-max-files`, `/error-request-logs`) are config fields: use
  `config_set` with their v8 path, for example `observability/logs/debug` or
  `routing/retry/request-retry`.
- `oauth-excluded-models`, `oauth-model-alias` and `oauth-request-scoped-errors`
  are `oauth/excluded-models`, `oauth/model-alias` and
  `oauth/request-scoped-errors` for `config_set`.
- SIWC binding and status, `POST /plugins/<id>/quota`, `get-auth-status` and the
  provider-specific `*-auth-url` routes: `management_request`.
- Not available over MCP: credential download (`/auth-files/download`,
  `/credentials/download`) returns raw tokens, and `api-call`
  (`/api-call`, `/requests/api-call`) sends a stored credential to any URL.
  `management_request` refuses them. Vertex service-account import needs a
  multipart upload, which the tools don't send; use the management API.
