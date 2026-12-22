# MCP server

The gateway serves its management API as an MCP server at `/mcp`, on the same
listener as everything else. Any MCP client that speaks streamable HTTP can
read and change the gateway, local or remote. Setup and client snippets are in
the README ([MCP server](../README.md#mcp-server)); this page lists what each
tool calls.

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
| `management_request` | write, destructive | `any /v0/management/* or /v8/management/* route except the blocked ones` |

Every tool carries MCP annotations: `readOnlyHint` on reads, `destructiveHint`
on deletes and overwrites, `idempotentHint` where repeating a call changes
nothing more, and `openWorldHint` when the gateway calls a provider or the
plugin store.

Resources: `ay-gateway://config` (the config file as masked YAML) and
`ay-gateway://guide` (a short usage guide for agents).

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
