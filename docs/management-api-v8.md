# v8 Management API

The base path is `/v8/management`. Configuration endpoints follow the structure in
[config.example.yaml](../config.example.yaml); operational endpoints are grouped
by function. The existing `/v0/management` API remains supported. Its reference is
available in the [management API guide](https://help.router-for.me/management/api).

## Access

The v8 endpoints use the same management key and remote-access policy as v0.
Send `Authorization: Bearer <management-key>` or `X-Management-Key: <management-key>`.
OAuth callbacks validate a pending login state and do not require a management-key
header. Home mode disables local management endpoints for both versions.

Authenticated management responses include `X-CPA-SERVER-ID` when an identity
is available, including on v0 routes that use the management key. Authentication
failures, OAuth callbacks without key authentication, and non-management routes do
not expose it.

A browser can call these routes only from a page the gateway serves itself. Another
origin, another port of the same host included, gets `403` with `other_site` before
the key is looked at, and there are no CORS headers. This holds for `/v0/management`,
`/v8/management`, `/v8/device`, `/mcp`, `/admin/api` and `/keep-alive`. A redirect from a provider
to the OAuth callbacks still works, and so does every client that is not a browser.

The same routes answer only under a name the gateway knows as its own: an IP address, `localhost`, the machine's name,
`server.host`, the names of its certificate, `management.people.address` and the list `management.hosts`. Under any
other `Host` the answer is `421` with `unknown_host`, before the key is looked at, unless a proxy on another machine in
`server.trusted-proxies` passed the request on. A proxy on the gateway's own machine is checked like a direct caller,
with the name in `X-Forwarded-Host` as well. See [names of the gateway](admin-page.md#names-of-the-gateway).

`GET /v8/management/server/server-id` returns the active server identity:

```json
{"server-id":"20fb88e4-73ab-44db-b5b5-4e7120ba3368"}
```

The endpoint and its header use the same authenticated request snapshot. The
identity is distinct from the Home node identifier: Home config updates do not
replace the local runtime identity.

## Configuration endpoints

All paths below are relative to `/v8/management`.

| Path | Methods | Description |
| --- | --- | --- |
| `/config` | GET, PUT, PATCH | Read, replace, or merge the complete configuration as JSON. |
| `/config.yaml` | GET, PUT | Read or replace the complete configuration as YAML. |
| `/config/<section>/<field>` | GET, PUT, PATCH, DELETE | Read or modify a section or field using its path in the v8 tree. |

GET renders the persisted configuration in the v8 layout without migrating the
file or adding omitted runtime defaults. Successful v8 configuration writes save
the latest layout; reads and rejected writes leave the file unchanged.
Historical v8 paths and request bodies remain accepted as aliases.

`server.server-id` is a nonzero, hyphenated UUID. Successful v8 writes trim and
lowercase an explicit UUID. If the resulting identity is missing, null, blank,
or invalid, the write saves a fresh UUIDv4. For example, deleting
`/config/server/server-id` rotates the identity, while an unrelated PATCH keeps
an existing valid ID. Include the current ID when using a full replacement if
clients should continue to see the same deployment. Successful writes return
`status`, `config-version`, and the saved `server-id`; the response header matches
the saved value. A read-only configuration without an explicit ID can show its
process-local ID in the read view without persisting it. Set an explicit UUID
if a read-only deployment needs the same ID across restarts.

Only the first YAML document supplies runtime settings. JSON and path writes
preserve the remaining documents byte-for-byte; YAML PUT replaces the complete
stream and preserves the trailing documents supplied in that request. Invalid
YAML in any document rejects the write without modifying the file.

Configuration GET responses and successful writes return a strong `ETag` for
the exact stored bytes. Use it as `If-Match` to guard against lost updates. A
stale conditional write returns `412 Precondition Failed`; an unconditional
write whose file snapshot changes during processing returns `409 Conflict`.
Re-read the configuration before retrying either response.

JSON writes accept the value directly, without a `{ "value": ... }` envelope.
PUT replaces its target. PATCH merges objects and replaces lists and scalars.
Scalar field updates retain existing comments; complete replacements use the submitted document.
DELETE removes a field. Paths identify mapping keys, not array indexes; replace
an entire list to change its entries. Optional per-key `null` overrides inherit
the corresponding group value. Legacy field names are rejected by v8 writes.

| Example path | Value or purpose |
| --- | --- |
| `/config/access/api-keys` | Client authentication keys, for example `["client-key"]`. |
| `/config/api-keys` | All upstream provider groups. |
| `/config/api-keys/codex` | Codex upstream groups. |
| `/config/client/codex/optimize-multi-agent-v2` | Boolean, default `false`; applies to Codex clients across OAuth and API-key routes. |
| `/config/observability/logs/debug` | A boolean, for example `true`. |
| `/config/routing/retry/request-retry` | A number, for example `0`. |
| `/config/plugins/configs/<id>` | A plugin configuration object. |

For example, `PATCH /v8/management/config` with this body disables additional
request retries while preserving other settings:

```json
{
  "routing": {
    "retry": {
      "request-retry": 0
    }
  }
}
```

JSON reads omit TURN usernames and credentials under
`oauth.providers.codex.live-media-relay.ice-servers`; YAML reads include them.
The Home-owned revision fields
`credentials.concurrency.lifecycle-config-revision`,
`credentials.concurrency.observation-barrier-revision`, and `plugins.auth-revision`
cannot be changed through these endpoints.

### Weighted routing with session affinity

Set `routing.strategy` to `weighted-round-robin` to use per-credential integer
`weight` values (default `1`, maximum `1000000`; non-positive values are excluded).
With `routing.session-affinity` enabled, sticky requests, parent inheritance,
Guardian selections, and LCP matches also consume weighted credits without moving
existing bindings. New or reselected sessions favor under-served credentials
within the same eligible credential set. For example, with weights `3:1`, four
sticky requests to the second credential can be compensated by twelve new
requests to the first when both remain eligible.

Different priority tiers, transport preferences, and retry/cooldown candidate
sets keep separate credits; returning to a set resumes its retained credits.
Pinned requests account against the eligible pool before pinning, within the
pinned credential's priority tier and transport class, even when session affinity
is disabled. Pinned and ordinary requests share the same weighted credits. A
lower-priority binding never shifts the request ratio among higher-priority credentials.

Settled credits are capped at ±32 times the eligible pool total, so request
ratios are approximate rather than guaranteed. While reservations are in flight,
committed balances can temporarily exceed the cap; their pending offsets remain
intact until the pool settles, including when the last reservation rolls back. Sticky requests still use their binding at
the cap, but stop adding compensation when their full credit delta cannot fit.
New sessions continue repaying debt and earning credit, so excessive sticky
traffic does not starve smaller-weight peers.

Credits are local to the CPA process and reset on restart, selector replacement,
or bounded pool-cache eviction. Concurrent selections see pending credit; local
selection/binding success confirms it, while failure releases it. In Home mode,
scheduling and credit accounting remain owned by Home. With matching CPA and Home
versions, retained WebSocket responses (including Codex duplex successors) report
`home_selection.reused` through usage so Home can charge later turns without
redispatching or acquiring another concurrency slot. The scheduling model is
carried separately from the upstream model. First-turn primary usage does not
charge again. Split additional-model billing records (such as image usage) carry
`home_selection.additional` and never add scheduling charges, even when they have
independent execution IDs. Each reused execution is charged once through primary
usage; redelivery of that execution ID is deduplicated.
Compensation arrives after completion and uses Home's current eligible
pool and API-key permissions, so it remains approximate. Old peers ignore the
optional metadata; missing usage cannot compensate a reused turn.

### Codex multi-agent configuration migration

`client.codex.optimize-multi-agent-v2` is the sole runtime setting. Loading older
YAML accepts `providers.codex.optimize-multi-agent-v2`,
`oauth.providers.codex.optimize-multi-agent-v2`, and the flat
`codex.optimize-multi-agent-v2` path. The client path always wins conflicts,
including explicit `false` or `null`. If it is absent, the historical OAuth path
wins over `providers`, which wins over the flat path.

These aliases now have client-wide semantics, not OAuth-only scope. Loading does
not rewrite legacy-only settings; normalization removes aliases conflicting with
the client path. A successful v8 write migrates the aliases while preserving their
comments. Historical API paths remain usable. Home configuration publishers
need matching client schema support before emitting the new path; older YAML
payloads remain readable.

## Operational endpoints

All paths below are relative to `/v8/management`. Request and response bodies
retain the corresponding business operation's fields.

| Path | Methods | Description |
| --- | --- | --- |
| `/config/upstream/<provider>` | GET, PUT, PATCH, DELETE | Manage shared provider settings. |
| `/server/server-id` | GET | Get the active deployment UUID. |
| `/server/latest-version` | GET | Returns the running version; the upstream release check is disabled. |
| `/requests/api-call` | POST | Make an authenticated upstream call. |
| `/routing/cooldown/reset` | POST | Clear credential cooldown. |
| `/routing/model-definitions/<channel>` | GET | Get model definitions. |
| `/observability/logs` | GET, DELETE | Read or clear application logs. |
| `/observability/logs/errors` | GET | List error-log files. |
| `/observability/logs/errors/<name>` | GET | Download an error-log file. |
| `/observability/logs/requests/<id>` | GET | Get a request log. |
| `/observability/usage/api-keys` | GET | Get API-key usage. |
| `/observability/usage/queue` | GET | Get queued usage events. |
| `/observability/usage/consumers` | GET | Get daily totals per consumer and model, see [Consumers](#consumers). |
| `/observability/usage/stats` | GET | Get usage by consumer, account, model, provider or program, also over time, see [Usage statistics](#usage-statistics). |
| `/observability/usage/live` | GET | Stream the usage of today and the last 5 minutes, and with `requests=1` each request, see [Live usage](#live-usage). |
| `/observability/usage/prices` | GET | Get the prices the cost is made of, see [Cost](#cost). |
| `/observability/usage/apps` | GET | List the programs that use each client key, see [Programs](#programs). |
| `/observability/usage/apps/<fingerprint>` | PUT, DELETE | Name an unknown program, or reject its name. |
| `/observability/usage/import` | POST | Add usage from before the gateway counted it, see [Import](#import). |
| `/observability/usage/limits` | GET | Get how full the limits of each account were, see [Limits history](#limits-history). |
| `/observability/usage/forecast` | GET | Say when each limit runs out, see [When a limit runs out](#when-a-limit-runs-out). |
| `/gateway` | GET | Start time, version, added time and the state of the access rules, see [State of the gateway](#state-of-the-gateway). |
| `/access/rules/start` | POST | Switch `account-scope` on, without a restart. |
| `/access/pause` | PUT, DELETE | Refuse every client key, and end that. |
| `/models` | GET | List every model with its accounts, other names, keys and price, see [Models a key can use](#models-a-key-can-use). |
| `/observability/requests/tries` | GET | Get the accounts tried for failed requests, and refusals, see [Tries](#tries). |
| `/observability/audit` | GET | List management changes, see [Audit trail](#audit-trail). |
| `/accounts/limits` | GET | The limits of every account that has some, as `/accounts` lists them, in `limits` by account id. Small enough to ask for each second. |
| `/consumer-counts` | GET | `last_used_at` of every client key and `use`, what counts towards its limits, by name, as in `/consumers`. Small enough to ask for each second. |
| `/consumers` | GET, POST | List client keys, or make one limited to chosen accounts. |
| `/consumers/<name>` | DELETE | Revoke a consumer. |
| `/consumers/<name>/answers` | GET | Dry run: which account would answer, see [Who answers](#who-answers). |
| `/consumers/<name>/usage-access` | PUT | Set whose usage a consumer sees, see [Usage for client keys](#usage-for-client-keys). |
| `/unnamed-keys/<fingerprint>/usage-access` | PUT | The same for a key without a name. |
| `/consumers/<name>/users` | PATCH | Add or take away people whose computers get the key, see [Computers](#computers). |
| `/devices` | POST | Connect a computer of a person, see [Computers](#computers). |
| `/consumers/<name>/note` | PUT | Set the note of a consumer. |
| `/unnamed-keys/<fingerprint>/note` | PUT | Set the note of a key without a name. |
| `/consumers/<name>/accounts` | PUT | Replace the accounts a consumer reaches. |
| `/consumers/<name>/key` | POST | Give a consumer a new key, with or without an overlap. |
| `/consumers/<name>/overlap` | DELETE | End the replaced key now. |
| `/consumers/<name>/rules` | PATCH | Pause, expiry, allowed models and limits, see [Rules](#rules). |
| `/consumers/<name>/counts` | DELETE | Set what counts towards the limits to zero. |
| `/consumers/<name>/template` | PUT, DELETE | Use a key template, or keep its values without it. |
| `/key-templates` | GET, POST | List or make key templates, see [Key templates](#key-templates). |
| `/key-templates/<name>` | PATCH, DELETE | Change or remove a key template. |
| `/config-file` | GET | Whether the config file can be used, see [A broken config file](#a-broken-config-file). |
| `/config-file/put-back` | POST | Write the running settings over a broken one. |
| `/config-versions` | GET | The last configs the gateway ran on, see [Config versions](#config-versions). |
| `/config-versions/<id>` | GET | What going back to one would change, by names. |
| `/config-versions/<id>/restore` | POST | Go back to one. |
| `/unnamed-keys/<fingerprint>/consumer` | POST | Make an unnamed key a consumer. |
| `/unnamed-keys/<fingerprint>?index=<n>` | DELETE | Revoke an unnamed key. |
| `/credentials` | GET, POST, DELETE | List, upload, or delete credential files. |
| `/credentials/models` | GET | Get credential models. |
| `/credentials/download` | GET | Download a credential file. |
| `/credentials/status` | PATCH | Change credential status. |
| `/credentials/fields` | PATCH | Change credential fields. |
| `/credentials/refresh` | POST | Refresh credentials. |
| `/credentials/verify` | POST | Run an operator-triggered, account-pinned inference verification using an isolated session and minimal 1-token prompt. |
| `/oauth/import?provider=vertex` | POST | Import a Vertex service account using a multipart `file` upload. |
| `/oauth/auth-url?provider=<provider>` | GET, POST | Start built-in or plugin OAuth (supports `name`/`auth_index` for targeted credential recovery and optional `verify` opt-in). |
| `/oauth/siwc/bind` | POST | Start SIWC binding to an existing file-backed Codex OAuth credential. |
| `/oauth/siwc/status` | GET | Read local SIWC credential status (`off`, `valid`, or `invalid`). |
| `/oauth/status?state=<state>` | GET | Get login status. |
| `/oauth/session?state=<state>` | DELETE | Cancel a login session. |
| `/oauth/callback` | GET, POST | Submit an OAuth callback. |
| `/plugins` | GET | List installed plugins. |
| `/plugins/<id>` | DELETE | Delete a plugin. |
| `/plugins/store` | GET | List the plugin store (supports optional `?refresh=true` to bypass cached release checks). This call and the install below are the only times the gateway contacts the store; `server.remote-lookups` does not change them. |
| `/plugins/store/<id>/install` | POST | Install or update a plugin. |
| `/plugins/<id>/quota` | GET, POST, DELETE | Read, fetch, or reset plugin quota. |

## Config versions

The gateway keeps the last 10 versions of its config file that it ran on. A version counts once it is
loaded and `account-scope`, when it is on, and every plugin in `plugins.require` run on it. A version that
is replaced before that is not kept.

- `GET /config-versions` lists them, newest first. `changed_by` is the management request that made a
  version and `replaced_by` the one that made the next, with `person` and `person_id` when somebody
  signed in as a [person](admin-people.md) made it, and `with_ai` when [Ask AI](ask-ai.md) prepared it. Both are `null` for an edit outside the API, and
  when several requests changed something at the same time.
- `GET /config-versions/<id>` shows what going back would change as setting names with `added`, `removed`
  or `changed`. Only the switches, numbers and choices of `routing` and `observability.logs` that the
  [admin page](admin-page.md) shows under Settings come with `before` and `after`; no other value is ever
  in the answer. Past 500 changes `not_shown` counts the rest. `widens` says in words what client keys could do afterwards that they can't
  do now, for example because provider accounts come back. `refused` says why it can't be restored now.
  `owner_only` lists the settings that make it a version for owners, like `api-keys.claude[].base-url`, and is empty
  for every other version. `follows` names what goes along with an account that gets its earlier id back, see below:
  `[{"account": "api-keys.claude[]", "consumers": ["team-app"], "templates": []}]`, with the list
  the account is in and never its name.
- `POST /config-versions/<id>/restore` goes back in one write. `If-Match` works as for `/config`. When a
  plugin does not take the result, the config is put back and the answer is `not_applied`. A version that changes
  where provider keys and requests go is for owners and the management key: an address (`base-url`), a proxy
  (`proxy-url`, the one for all in `requests` or one of a group or a key), `headers` or the relay servers of Codex
  Live (`ice-servers`, their addresses and credentials), also when only the key or the name they belong to is
  another one. The keys of a group belong to its address, proxy and headers: another key in `keys`, one more or one
  fewer makes these settings of the group count as changed. A [person](admin-people.md) who is no owner gets 403 `owner_only` with `paths`,
  the same list as `owner_only` above, and nothing is written. A new order of the same entries is no such change.
  A version is for owners as well when it differs in what the gateway fetches on its own or sends with every request:
  the sources of the model lists (`models.catalog`, `models.codex-catalog`, `models.devin-catalog`), the plugin store
  (`plugins.store-sources`, `plugins.store-auth`), `server.github-token`, `server.remote-lookups`,
  `observability.usage.fetch-usage-prices`,
  `requests.passthrough-headers`, the `header-defaults` of a provider, the address Codex Live gives out
  (`oauth.providers.codex.live-media-relay.public-ip`), `openapi-location` of a Vertex key, and `session-key` or
  `organization-uuid` of a `claude-console` account. In a config with the layout from before `config-version: 8`
  these are `github-token`, `remote-lookups`, `fetch-usage-prices`, `passthrough-headers`, `codex-header-defaults`,
  `claude-header-defaults`, `codex.live-media-relay.public-ip` and `vertex-api-key[].openapi-location`. A switch
  that is off counts like one that is not set.
  The same holds for a version that changes a bought account the key of [Ask AI](ask-ai.md) reaches, in any setting
  of it: another key, name, rank or model list, or an account that comes back or goes. `paths` then has the list the
  account is in, like `api-keys.claude[]`, and never its name. It also holds for a signed-in account that key
  reaches: a version with other `oauth.excluded-models`, `oauth.model-alias` or `oauth.settings` for its provider
  decides which models answer there, and `paths` has that setting, like `oauth.model-alias.claude`.

Going back does not change who gets in, or over which address. These settings stay as they are now and are
listed in `stays_as_now`:

- all of `access`: client keys, their rules and the templates. A key that was revoked, paused, limited or
  renewed since then stays that way
- all of `management`, with the addresses in `management.people`, and `server.host`, `server.port`, `server.tls` and `server.trusted-proxies`
- which plugins load and are required, the settings of `account-scope`, and those of every plugin that can
  decide who gets in, which account answers or what a request asks for. A plugin that does not run now
  counts as one of them
- the websocket sign-in, `observability.pprof`, `oauth.auth-dir`, `server.kv-store`, the server id and the
  revisions Home owns

One thing in them does change. The id of a bought account is made from its key, address, proxy, prefix and
headers, and from its name for the OpenAI format. A version in which the same key of the same provider has
another one of these gives the account its earlier id. The lists of client keys, the groups, the key
templates, the lists of limited people, the note and the usage that name the id of now get the earlier one in the
same write, as they do when the address is changed in the back office, so no key is left with an account that is
gone. `follows` in the preview and in the answer says which. A group keeps the id of now next to the earlier one,
with the comment `# replaced, goes with the next one`. Where a provider has the same key twice, the name of the
account decides which is which, and what is still open after that does not follow. A key that was replaced since
is another key: what names its account does not follow.

When the key of [Ask AI](ask-ai.md) names such an account, in its lists or in those of the key it follows, the version changes an
account that key reaches and is for owners, like every other one of that kind. A list that already names the
earlier id, by hand or from then, counts again when the account has that id: `widens` says so, and for the key of
Ask AI it makes the version one for owners too.

Provider accounts and all other settings do go back, and that can widen what a client key reaches: see
`widens`. An account that comes back and has lost its group since is refused with `account_lost_its_group`,
because every key of the default group would reach it.

The versions are in the folder `<config file>.history` with mode 0700, its files with 0600. They hold
provider keys like the config does, but no client keys, no management key and no comments. After going
back, what is in the config now as well keeps its comments. Each copy is checked against the SHA-256 it was stored with, and one
that differs is refused with `version_damaged`. A damaged list is renamed to `index.broken` and the history
starts again. When the folder can't be written, the gateway runs on without a history. Each of these logs a
warning. With Home there is no history.

### A broken config file

When an edit breaks the config file, the gateway goes on with the settings it has. Management actions that
would write the file are refused with 500 `invalid_config`, and `config_file` says where it is wrong:

```json
{"error": "invalid_config", "message": "...", "config_file":
  {"line": 41, "field": "access.managed-keys[0].limits.requests-per-minute", "reason": "..."}}
```

`line` or `field` is missing when it isn't known. Neither they nor `reason` hold a value of the file.

- `GET /config-file` answers with `valid`, the same `problem`, and in `changes` what putting back would change
  in the file, by setting names. `changes` is `null` when the file can't be read at all.
- `POST /config-file/put-back` writes the settings the gateway runs on, byte by byte as they were loaded: with
  the client keys, their rules and the comments. The broken file goes to the `.history` folder first, and
  `kept_as` is its name there. It has mode 0600, holds what the file held, keys too, and the last 3
  are kept. `If-Match` works as for `/config`. A valid file is refused with `config_valid`. A file that was
  deleted is written again with the mode it had, and one behind a link at the place the link leads to.

`ay-gateway config check` and `ay-gateway config put-back` do the same from a terminal.

Put the settings back, or repair the file, before a restart: **a gateway doesn't start with a broken file**.
It writes `failed to load config` with the reason to its log and exits with status 1. The running settings are
gone then, and the versions above don't hold client keys, so the way back is to repair the file by hand,
starting at the line in that message or the one after it.

## Consumers

A consumer is a client key with a name and a list of accounts it can reach. It is stored as a key in
`access.api-keys` and a pin of the `account-scope` plugin, both saved in one write. Every change but
that of its [rules](#rules) is refused with `account_scope_inactive` while the plugin isn't running on the current config. One case
is allowed: when the plugin is installed and only off because no pin and no scope is left,
`POST /consumers` turns it on again together with the new pin.

`POST /consumers` takes a name and accounts from the `accounts` list of `GET /consumers`, by id,
file name or auth index:

```json
{"name": "bot", "accounts": ["claude-acme.json"]}
```

```json
{
  "status": "ok",
  "name": "bot",
  "key": "<48 hex characters>",
  "note": "the key is shown this once, store it now",
  "consumer": {
    "name": "bot", "managed_by": "gateway", "protected": false, "scope": "main",
    "accounts": [{"id": "claude-acme.json", "provider": "claude", "disabled": false}],
    "credential_globs": ["claude-acme.json"], "shared_globs": [],
    "key_list": [{"fingerprint": "7dd259c8", "present": true}],
    "created_at": "2026-01-02T03:04:05Z", "state": "active", "rules": null
  }
}
```

The answer comes after the plugin took the change. If the plugin refuses it, the config goes back to
what it was and the answer is `not_applied` without a key. `fingerprint` is the start of the key's
SHA-256.

- One consumer can reach accounts of one scope, plus accounts of the default scope. Other mixes are
  refused with `mixed_scopes`.
- `PUT /consumers/<name>/accounts` changes who answers: the accounts, their [order and shares](#accounts-order-and-shares),
  the next models, or the consumer it follows. What is left out stays.
- `POST /consumers/<name>/key` returns a new `key`. The old one stops working at once, also for a
  request that is under way and tries another account. With `{"overlap_minutes": 1440}` both work for
  that long, up to 90 days, and then the old one ends by itself. `key_list` shows its `ends_at`, and
  `DELETE /consumers/<name>/overlap` ends it earlier. Usage and rules belong to the consumer, so both
  keys share them. While an overlap runs, a second one is refused with `overlap_running`.
- `DELETE /consumers/<name>` removes the key and the pin. The gateway's only client key can't be
  removed: without any key it would accept every request. Removing the last pin while no other scope
  is left also turns `account-scope` off, because the plugin refuses a config with nothing to
  enforce (`account_scope_disabled` is true in the answer). A 502 with `revoke_not_confirmed` means
  the config is saved but the running gateway didn't confirm it: the key may still work until a
  restart.
- A name that looks like a token is refused with `invalid_name`.
- `GET /consumers` marks the key that [Ask AI](ask-ai.md) answers with: `"ask_ai": true`. People of the back office who
  are no owners can't change it, see there. The management key can.
- `POST /consumers` also takes the fields of [rules](#rules), in the same write: the key is never there without them, and
  with a wrong one (`invalid_rule`) no key is made. With a `template` only `paused` and `expires_at` are taken.
  A key that [follows another](#accounts-order-and-shares) takes all of them, as one with accounts does. `accounts`,
  `same_as` and `template` exclude each other.
- `last4` next to a `fingerprint` is the end of the key, for people. It is missing for a key of fewer than 20 characters and one
  the gateway no longer has.
- `note` in `POST /consumers`, or `PUT /consumers/<name>/note` with `{"note": "..."}`, keeps one line of up to 200
  characters for people. `GET /consumers` has it in `note`. It is stored in `access.key-notes`, stays when the key is renewed
  and goes with the consumer. `""` takes it away. A text that looks like a key is refused with `invalid_note`. On the command
  line it is `ay-gateway consumers note bot "for the build server"`.
- Pins this API didn't make, and the one of the first client key, are `protected`: `ay` profiles run
  on such pins and the gateway can't tell which. Changing one needs `force`, as `?force=true` or in
  the body.

`GET /consumers` also lists `scope_list`, the keys a scope lists, and `unnamed_list`, the keys that
nothing limits and that reach every account of the default scope. `first` marks the gateway's own key
there. Consumers and unnamed keys have a `last_used_at` once usage was recorded for them, see
[Usage per consumer](#usage-per-consumer). `state` of a consumer is `active`, `paused`, `expired` or
`no_key`, or `no_accounts` when its list is empty or the consumer it [follows](#accounts-order-and-shares) is gone.

`active` says whether `account-scope` runs on the gateway's current config. `refused` is true when the
plugin is loaded but does not take that config: every request is then turned away until the config is
corrected.

An unnamed key is addressed by `fingerprint` and `index` from the same entry of `unnamed_list`. If the
key at that index has another fingerprint, the list changed since it was read: the answer is
`key_list_changed` and nothing is written.

- `POST /unnamed-keys/<fingerprint>/consumer` takes
  `{"index": 2, "name": "bot", "accounts": ["claude-acme.json"]}`. The key stays the same, is not in the
  answer, and reaches only those accounts from then on. `order`, `next_models` and `same_as` go here, too. A request that is under way fails if only an
  account it lost could serve it. The gateway's first key needs `force`.
- `PUT /unnamed-keys/<fingerprint>/note` takes `{"index": 2, "note": "Shop bot"}`, by the rules of a consumer's
  note, and `""` takes it away. It also works for a key of `scope_list`, and both lists have it in `note`. The back office
  shows it as the name of the key. What the key reaches, its limits and its usage stay as they are, and it needs neither
  `force` nor `account-scope`. It is stored in `access.key-notes` under `unnamed:<fingerprint>`, goes along when the key
  gets a name and goes when the key is revoked.
- `DELETE /unnamed-keys/<fingerprint>?index=2` removes the key, also while `account-scope` is off. The
  gateway's first key is refused, with `force` too.

Changes to the config write a new file next to the old one and rename it into place, so a power cut
leaves the old config or the new one. A symlink stays, and so do owner, mode and extended attributes.
Where that isn't possible, for example in a read-only folder, with a config file mounted on its own
in a container, with several hard links or with a macOS access list, the file is written in place. Keep `access` before `plugins` in such a file: a write
cut short during a revoke then can't leave the key without its limit.

Errors are `{"error": "<code>", "message": "..."}` and never repeat what was sent.

### Computers

On a gateway with [people](admin-people.md) a consumer can have users. Their computers get its key by themselves, now and
after each renewal, see [who uses a key](admin-people.md#who-uses-a-key).

- `POST /consumers` takes `"users": ["<person id>"]`, and `PATCH /consumers/<name>/users` takes
  `{"add": ["<person id>"], "remove": ["<person id>"]}`. Both can be left out, and whoever is in neither stays. Adding
  somebody who has the key and removing somebody who doesn't is no error.
- `"me"` is the only owner of the gateway. With none or several it is 409 `choose_person`, and adding somebody who isn't
  there or is switched off is 400 `unknown_person`. Nothing is made or changed then. Changing users needs neither
  `force` nor `account-scope`.
- `GET /consumers` has `users` for each consumer, with `id` and `name`.
- `POST /devices` with `{"name": "MacBook", "person": "<person id>"}` connects a computer without a code, for a machine
  that has the management key. Without `person` it is for the only owner. The answer has the token this once:

```json
{"token": "aypc_...", "person": {"id": "5f0c...", "name": "Ada"}}
```

The token opens only [`/v8/device`](admin-people.md#computers), which is not part of this API and doesn't take the
management key. An 11th computer of a person is refused with 409 `too_many`. There is no MCP tool for this route, because
its answer is a secret.

### Rules

`PATCH /consumers/<name>/rules` changes the rules it names. A field that is left out stays as it is,
and `null` takes the rule away:

```json
{
  "paused": false,
  "expires_at": "2027-01-31T18:00:00Z",
  "models": ["gpt-6", "claude-*"],
  "tokens_per_day": 2000000,
  "tokens_per_month": null,
  "requests_per_minute": 60
}
```

| Rule | A request that breaks it gets |
| --- | --- |
| `paused` | 403 `client_key_paused` |
| `expires_at`, or the end of an overlap | 401 `client_key_expired`, `client_key_replaced` |
| `models` | 403 `model_not_allowed`, or 400 `model_unclear`. The model lists leave the others out |
| `tokens_per_day`, `tokens_per_month` | 429 `daily_token_limit_reached`, `monthly_token_limit_reached` |
| `requests_per_minute` | 429 `requests_per_minute_reached` |

- The gateway enforces rules itself, before it chooses an account and whether `account-scope` runs or
  not. The error has the form of the API the client uses (Anthropic, Gemini or OpenAI), and a 429 has a
  `Retry-After`. The Anthropic form has no field for the code, only the message.
- `models` takes the names clients send, where `*` stands for any text. A thinking suffix like
  `gpt-6(high)` doesn't matter. Images and videos go by the image or video model.
- A key with `models` needs every model a request names on its list, not only the main one: fallbacks,
  the model of an advisor or image tool, the one that transcribes a voice session. Bodies are searched
  for fields with `model` in the name, conversations and tool schemas left out. 400 `model_unclear` means that a
  top-level field is there twice, that such a field has no name in it, that the body isn't valid JSON,
  or that a search names no model. Each message on an open websocket is checked the same way.
  `parameters` of a tool count as a schema only for `"type": "function"`, other tools can set models there.
- A body is read the way its route reads it, not the way its `Content-Type` says. Only image edits,
  `POST /openai/v1/videos` and the start of a call take forms, all other routes read JSON.
- Voice sessions go by the name the client asks for, `gpt-realtime` when it gives none on a websocket and
  `gpt-live-1-codex` on a call. A client secret keeps the name it was made with. A message that would
  switch the session to another model ends it. Without `live-media-relay` the data channel of a WebRTC call doesn't pass
  through the gateway, so only the start of the call is checked.
- Tokens are input, output and cache writes. Cache reads don't count and are shown as
  `cache_read_tokens`. Days and months are calendar ones in the gateway's time zone (`time_zone` in
  `GET /consumers`), and a request counts for the day it began.
- Counts start with the first rule and are saved every two seconds, so a restart keeps them and a crash
  loses at most that. They are apart from the usage statistics. `use` of a consumer shows them, with
  `saved: false` when the store can't be read. `DELETE /consumers/<name>/counts` sets them to zero.
- The tokens of a request are known when it ends. Requests that run when a limit is reached finish, so
  a consumer can go over a token limit by what they use. `requests_per_minute` is exact, and is the way
  to keep that small. A turn on a websocket and a token count are requests too, a model list is not.
- A provider reports the tokens at the end of its answer. When a client hangs up before that, or none are
  reported, the gateway estimates them for a consumer with a token limit: the input from the size of
  the request, 4 bytes a token, and the output from the text already sent. What was reported so far
  is the least it takes, and a report that comes later replaces the estimate. Files count as 1000 tokens or more
  by size. `estimated_tokens` is the estimated part of `tokens`. An estimate can't tell cached input, so
  all of it counts, and it doesn't see what the provider keeps, as with `previous_response_id`. A request
  that the provider refused counts nothing.
- A token limit needs the local store and is refused with `no_local_store` without one. When the store
  can't be read later, the consumer gets 503 `token_count_unavailable` instead of running without its
  limit. The other rules work without the store.
- Tokens of live voice sessions can't be counted, so a consumer with a token limit can't open one. The
  searches of `/muse-code` and `/alpha/search` report no tokens either; they count as requests only.
- A pause, an expiry and the end of a key close its open websockets, tunnels and voice sessions. Plain
  requests that are under way finish, and their tokens count for the consumer when the key is replaced
  meanwhile. A key with rules that is gone gets 401 `client_key_revoked` for a day, and `Invalid API key` after that.
- A realtime client secret stops working with the key it was made with, whether that key has rules or not.
- The gateway's first client key can't have rules (`first_key`): `ay` and other local tools use it as the
  gateway's own. It can be replaced with an overlap. The new key then takes its place in `access.api-keys` at once, and the
  old one works on from `managed-keys` until its end.
- A rule change that is saved but not confirmed by the running gateway gives 502 `not_confirmed` and is
  not undone.

A key with rules is not in `access.api-keys` but in `access.managed-keys`. The first rule moves it there
and taking the last one away moves it back, each in one write:

```yaml
access:
  api-keys:
    - "..."
    - "not-a-client-key-..." # keeps older versions closed, no client can use it
  managed-keys:
    - id: 9f86d081884c7d65
      name: bot
      keys:
        - key: "..."
      limits:
        requests-per-minute: 60
```

#### Older versions

Versions up to 0.6 don't know `managed-keys` and refuse these keys. They also accept every request when
`api-keys` is empty, which is why the gateway keeps the `not-a-client-key` entry there as long as there
are keys with rules. When such an older version saves the config, it turns the block into a comment at
the end of the file. The keys then stay refused in newer versions too, until the block is put back
under `access`. `name` ties an entry to its pin; an entry without a pin is refused and listed in
`rules_without_pin`. 0.7 to 0.12 don't know [the order of a key](#going-back-to-012-or-older). 0.7 knows these keys but not [templates](#key-templates), and doesn't start while a key uses one.

### Accounts, order and shares

Each consumer has its own list of accounts, plans and bought keys of any provider mixed, and says how they take turns.
`answers` in `GET /consumers` and in the answer of every change is what applies:

```json
{"order": "by-share",
 "accounts": [{"id": "claude-acme.json", "share": 80}, {"id": "claude-acme2.json", "share": 20}],
 "next_models": {"on": false, "models": []},
 "same_as": "", "followed_by": ["phone"], "differs": false}
```

`PUT /consumers/<name>/accounts` changes any of it. What is left out stays:

| Field | |
| --- | --- |
| `accounts` | the whole new list, in the order they answer. Each is an id or `{"id": "claude-acme.json", "share": 80}` |
| `order` | `gateway`: as `routing.strategy` and the priority and weight of the accounts say, the same for every key. `fill-first`: the first account until it is refused or at its limit, then the next. `in-turn`. `by-share`: whole percents that add up to 100, and 0 leaves an account out. Shares without this order are refused (`invalid_shares`) |
| `next_models` | `{"on": true, "models": ["gpt-6-luna"]}`, see [below](#going-on-with-another-model). They need an order other than `gateway` (`invalid_order`), also when the consumer has one account. Going back to `gateway` while they are on takes `{"on": false}` in the same request |
| `same_as` | the name of a consumer to follow. It goes with none of the others |

- `POST /consumers` and `POST /unnamed-keys/<fingerprint>/consumer` take the same fields.
- A consumer that follows another one has its accounts, order, shares and next models, now and after each change of
  them, and shows them in `answers`. The two share the turns. Keys, rules and limits stay its own.
- Sending `accounts` or `order` to a follower ends the tie, and it keeps a copy of the rest. `next_models` alone is
  refused with `follows_another`.
- A change reaches the consumer and all that follow it in one write, without a restart. `consumers_changed` names the
  followers. Requests that are under way end where they are.
- A follower reaches only what the pin of the one it follows has as well, also after an edit of the config by hand. When
  that one has no pin, the follower reaches nothing.
- `same_as` is refused with `not_found`, `follows_itself`, `follows_another` (that one follows somebody itself),
  `followed` (others follow this one) and `cannot_be_followed`: the one with the gateway's first client key, one with a
  [key template](#key-templates) and one without accounts.
- `DELETE /consumers/<name>` while others follow it is refused with `followed`, and `consumers` lists them. A new key
  for it changes nothing for them.
- The first client key of the gateway can have accounts, but no order and nobody to follow (`first_key`). A consumer
  with a template takes nothing here (`uses_template`).
- All accounts of a consumer have to fit together: one scope, plus the default scope (`mixed_scopes`). Changes need
  `account-scope` to run.
- With an order of its own, the priority and weight of an account don't count for the consumer. The [ranks](#accounts)
  of the keys of one address do: a key with a lower rank waits, and the keys that work have the shares of that address
  together. A key with a share of 0 stays out, also when the others of its address are at their limit.
- With session affinity a conversation stays on its account. New shares or another order don't move it. When its account
  is taken away it goes on with another one at once, also with `rebind-on: never`. A restart forgets where the
  conversations were.

A consumer never gets an account outside its list, whatever model, prefix, retry or fallback a request asks for. This is
checked twice: by its pin in `account-scope`, which holds the same accounts, and by the gateway when it picks one.
Without accounts every request is refused.

The order is in `access.key-accounts`, next to the entry of the consumer in `access.managed-keys`:

```yaml
access:
  managed-keys:
    - id: 9f86d081884c7d65
      name: laptop
      keys: [{key: "..."}]
  key-accounts:
    - name: laptop
      order: by-share
      accounts:
        - {id: claude-acme.json, share: 80}
        - {id: claude-acme2.json, share: 20}
      next-models: {on: true, models: [gpt-6-luna]}
    - name: phone
      same-as: laptop
```

A consumer without an entry has the accounts of its pin and the gateway's order. An entry without its key in
`managed-keys` has no effect, and `warnings` in `GET /consumers` names it. After an edit by hand the pin is from before
it, so the consumer reaches only what is in both. `differs` is true then, and saving its accounts puts it right, also
when they are the same. For a follower, save those of the one it follows.

On the command line, `ay-gateway consumers accounts laptop` shows this and changes it with options, for example
`--accounts claude-acme.json=80,claude-acme2.json=20 --order by-share`, `--next-models gpt-6-luna` or `--same-as desk`.
`ay-gateway consumers undo laptop` takes the last change back.

#### Going on with another model

With `next_models.on`, a request goes on with the next model of the list when no account of the consumer can serve the one it
asked for: all are refused, resting or at their limit, or none has it. It is off unless set.

- The models come in the order of the list, each at most once, up to 10. Requests are translated between the formats
  of providers as always.
- The answer names the model that was used where its format has a field for it. The headers `X-Ay-Model` (used) and `X-Ay-Asked-Model` (asked)
  are there only when a request went on. A log line, `went_on_with` in [tries](#tries) and `goes_on_with` in
  [who answers](#who-answers) say so, too. On a websocket there are no headers.
- Usage, limits and prices count the model that was used. The request takes one place in `requests_per_minute`.
- A model that the [rules](#rules) of the consumer don't allow is left out.
- A stream goes on only before its first byte. After that it ends with its error.
- A request stays with its model when something is wrong with the request itself (400 and the like), when the client left, when
  it has a `previous_response_id` (the start of the conversation is with the provider), when it compacts a conversation,
  and for images, videos, speech and live sessions.
- When none of the models can be served, the client gets the error of the model it asked for.

#### Taking a change of accounts back

`POST /consumers/<name>/undo` takes the last change of who answers back: the accounts, the order, the shares, the next
models or the tie to another consumer. The ones that follow it go back with it. A second time brings the change back.
`undo` in `GET /consumers` says where it would go, `null` for nowhere:
`{"at": "2026-01-02T03:04:05Z", "accounts": ["claude-acme.json"], "order": "in-turn", "same_as": ""}`.

A change can be taken back for 7 days. After that `undo` is `null` and the answer is 409 `undo_expired`. It also needs
all of what was there: the answer is 409 `undo_outdated` when one of the accounts of then is gone, because going back to
a part of them would be another change than the one taken back. Going back to following a consumer means the accounts it
had then: when it has others now, or is gone, the answer is `undo_outdated` as well. So it is for a change of 0.11 or
0.12 that had to do with a pool. [Config versions](#config-versions) don't help here: they leave client keys and their
accounts as they are.

The keys of the consumer stay as they are, as with a change of its accounts. That includes a hash in a pin written
by hand whose key is not in `access.api-keys`: it stays in the pin, in its place.

### Accounts

`GET /accounts` lists plans and bought keys together. A bought key account is one entry of `api-keys`, in the same
form for every format:

```json
{"accounts": [
  {"id": "claude-acme.json", "kind": "plan", "provider": "claude", "format": "claude", "name": "dev@example.com",
   "note": "", "enabled": true, "state": "active", "until": null, "billing": "plan",
   "limits": [{"window": "5h", "used_percent": 41.5, "resets_at": "2026-01-02T08:00:00Z", "seen_at": "2026-01-02T06:12:40Z"}],
   "priority": 0, "account_ids": ["claude-acme.json"], "used_by": {"consumers": ["bot"]}},
  {"id": "openai-compatibility/0", "kind": "bought_key", "provider": "openai-compatibility", "format": "openai",
   "name": "acme", "address": "https://api.example.com/v1", "group": 0, "note": "", "enabled": true, "state": "active",
   "until": null, "billing": "pay_by_use", "limits": [], "priority": 0,
   "account_ids": ["openai-compatibility:acme:0123456789ab"],
   "keys": [{"key": 0, "fingerprint": "1a2b3c4d", "id": "openai-compatibility:acme:0123456789ab", "rank": 1,
             "enabled": true, "state": "active", "until": null, "used_by": {"consumers": []}}],
   "models": [{"name": "gpt-6-luna", "alias": "luna", "on": true}],
   "used_by": {"consumers": []}}
]}
```

- `state` is `active`, `off`, `needs_sign_in`, `needs_verification`, `plan_ended`, `limit_reached`, `resting` or `error`.
  `account_ids` are the ids that consumers take. Keys are never shown.
- `needs_verification` is a login that Google refuses until its owner confirms the account, on the page in `verify_url`.
  All its models rest and requests go to the next account. It is tried again after a day, at `until`. An answer, also one
  to a test of the account, or a new sign-in ends it at once. `GET /credentials` marks it with `needs_verification: true`.
- `seen_at` of a limit is when the provider said so, in an answer or when the gateway asked.
- `plan_ended` is a Claude login that Anthropic refuses with a 403 `oauth_not_allowed_for_organization`, because its plan
  ended or a payment is due. All its models rest and requests go to the next account. It is tried again after 30 minutes,
  at `until`, which is `null` once it may be tried. The state stays until an answer, a limit of the plan or a new
  sign-in, which also end the rest. It has no `limits` and no `plan`: what was known from before is dropped, also from
  [`/usage/forecast`](#when-a-limit-runs-out). `GET /credentials` marks it with `plan_ended: true`. An Antigravity login
  is `plan_ended` when Google names a paid plan no more. It does not rest, because the free plan may still answer.
- `limits` of an Antigravity login are `5h` and `7d` for the pool all Gemini models share. Other pools have their name in
  front, like `claude and gpt 5h`. Google does not send them with an answer, so the gateway asks: every 15 minutes, every
  5 while the login is used, and when a limit is reached.
- A Codex login whose paid plan became the free one is `plan_ended`, too, until the next answer of a model. It does not
  rest, because the free plan has models, so `until` is `null`, and it keeps its `plan`. The gateway renews the token at
  once when an answer or the Codex usage names another plan than the token.
- `limit_reached` is an account that was refused because of a limit, and a Claude, Codex or Antigravity login with a window
  that is 100% used and covers all models. `until` is the reset. A used up window of some models only, like the week of Fable,
  shows in the [dry run](#who-answers) for these models. `GET /credentials` marks it with `limit_reached: true`.
- `used_by.consumers` are the consumers that can reach the account. Keys nothing limits aren't in it.
- Not in the example: `email` (who is signed in), `plan` (`Max 20x`, missing until it is known), `scope` (the group of
  account-scope), `since` (the first sign-in, for logins from this version on), `proxy` of a bought key and `weight`.
  The proxy comes without its login (`hidden` stands for it) and without a query, as both can be secret.
  Bought keys have a `weight` each, and the account has one when they are the same. `groups` lists the groups with how many
  client keys reach all of each.
- `display_name` in `PATCH /credentials/fields` names a login in this list. The file and the id stay.
- `rank` orders the keys of one account, 1 first. A lower one is used only while the higher ones are refused or at
  their limit, and equal ranks share the work.

`PATCH /bought-keys` changes ranks, models and the note, any of them:

```json
{"provider": "openai-compatibility", "group": 0, "name": "acme",
 "ranks": [{"key": 0, "fingerprint": "1a2b3c4d", "rank": 2}, {"key": 1, "fingerprint": "5e6f7a8b", "rank": 1}],
 "models": [{"name": "luna", "on": false}], "note": "team budget"}
```

`ranks` names every key of the account. A model goes by the name clients use, the alias if it has one. When the list
changed since it was read, the answer is `key_moved`. In the config a rank is the `priority` of a key: the first one has that of
its group and each rank below one less. A model that is off is in `excluded-models`, or has `disabled: true` in the OpenAI
format. Notes of bought keys are in the local store, not in the config.

`POST /accounts/models/refresh` `{"id": "copilot-7.json"}` asks the provider of one login which models it has now. Only
Copilot has a list for each account. The others answer 409 `shared_models`: use `POST /models/refresh`.
`POST /models/refresh` reads the three model lists again from where they come from: a source set under `models`, or
the default remote lists when `server.remote-lookups` is `true`. A list that is the one of the release is not
fetched: its entry in `catalogs` has `"skipped": true` and the source `embed`. That is every list in a config
without sources while `server.remote-lookups` is `false`, the default.

### Setup of an app

`GET /consumers/<name>/setup?app=Billing%20tool` has what a text needs that tells a coding agent how to connect an app:

```json
{"consumer": "bot", "app": "Billing tool", "state": "active",
 "addresses": {"base": "https://gateway.example.com", "claude": "https://gateway.example.com",
               "openai": "https://gateway.example.com/v1", "gemini": "https://gateway.example.com",
               "mcp": "https://gateway.example.com/mcp/models"},
 "address_from": "config", "only_this_machine": false,
 "models": [{"id": "claude-opus-5-6"}],
 "limits": {"models": ["claude-*"], "tokens_per_day": null, "tokens_per_month": null, "requests_per_minute": 60, "expires_at": null},
 "next_models": []}
```

The client key is never in it. `mcp` is the address of the [MCP server for models](mcp-server.md#ask-models-from-an-agent),
and is missing when `access.mcp-models` is `false`. `address_from` says where the address is from: `management.people.address` (`config`), the
address this request came to (`request`), or the port of the gateway (`listen`). Behind a reverse proxy the forwarded host
and protocol count only when the proxy is in `server.trusted-proxies`.

### Updating from 0.11 or 0.12

These versions had pools: named sets of accounts in `access.pools`, and their keys in `access.pool-keys`. They are read as
the accounts of each key now, and no key reaches another account through it:

- A key that used a pool gets the accounts, the order, the shares and the next models of it. When several keys used one,
  the first in the file has them and the others follow it.
- A key whose pool was gone has no accounts. It stays refused, with the state `no_accounts`.
- A pool no key uses is left out, with a line in the log. So are the notes of pools.
- When the pin of a key had more than its pool, after an edit by hand, the pin gets what both have. With nothing in both
  it gets `not-an-account`, a name no account has: an older version would let the key go on with the rest.

The file changes with the first save. **Keep a copy of it before the update**: the older settings in `config.yaml.history`
don't hold client keys and pools.

`PUT /consumers/<name>/pool`, `/pools`, `ay-gateway pools` and the MCP tools `pools_list`, `pool_*` and
`consumer_use_pool` are gone. A script that uses them has to change. `/config/access/pools` and
`/config/access/pool-keys` can't be written any more, and a `PATCH` of `/config` can't bring them in (`pools_gone`). A
whole config that still has them can be saved, and is converted.

### Going back to 0.12 or older

0.7 to 0.12 start with the file as this version saves it. They don't know `access.key-accounts`:

- Every key works on with the accounts of its pin, and with the gateway's own order. It never reaches more. Orders, shares
  and next models have no effect, and a key that followed another one keeps the accounts it has.
- After an edit of `key-accounts` by hand the pin can have more than the entry (`differs`). Save the accounts of the key
  again before you go back.
- When the older version saves the config, the block becomes a comment at the end of the file, `# access.key-accounts:`.
  When the file ends with a comment block already, as after an earlier save that turned something into a comment, 0.10
  and older drop it without one. Keep a copy of the config before going back.
- After the next update the keys have the accounts of their pins and the gateway's order, until the block is back under
  `access`.
- With the copy from before the update, 0.11 and 0.12 have their pools again. Keys made since are not in it.

0.10 and older don't know `access.key-notes` and `access.keys-paused` either:

- Notes of keys are not shown.
- A pause of all keys does not hold there: every key works again.
- Ranks in the OpenAI format have no effect there: the keys of an address share the work. **A model of such an account
  that is off can be used again.** The other formats keep both.

### Key templates

New setups should have a consumer [follow another](#accounts-order-and-shares) instead: its limits stay its own, and it has
the order and the shares of the other one. Templates go on working. A consumer with a template has the gateway's order,
no other consumer can follow it, and one that others follow takes no template (`followed`).

A key template is a named set of accounts, models and limits that consumers can use:

```json
{"name": "basic", "accounts": ["claude-acme.json"], "models": ["claude-*"], "tokens_per_day": 2000000}
```

- `POST /key-templates` makes one. `PATCH /key-templates/<name>` changes the fields it names (`null`
  takes a limit away) and, in the same write, every consumer that uses the template. The answer lists
  them in `consumers_changed`. When a consumer has values that were set by hand in the config file and
  would be replaced, nothing is changed and the 409 `edits_would_be_lost` lists them in `consumers`. Send
  `"replace_edits": true` to go on.
- A new consumer uses one with `{"name": "bot", "template": "basic"}` instead of accounts. An existing
  one gets it with `PUT /consumers/<name>/template` and `{"template": "basic"}`. The accounts, models and
  limits it had are gone then. Its key, pause and expiry are its own and stay.
- Each consumer has the limits for itself. They are not shared.
- While a consumer uses a template, its accounts, models and limits can only be changed there
  (`uses_template`). `DELETE /consumers/<name>/template` detaches it, and it keeps the values.
- A template in use can't be removed (`template_in_use`). `?detach=true` removes it and detaches its
  consumers.
- A change of accounts needs `account-scope` to run, and is undone when the plugin refuses it. Models
  and limits don't need the plugin.

Templates are stored in `access.key-templates`. Every consumer holds a copy of the values in its pin and
its entry of `access.managed-keys`, and only that copy is enforced. `differ` in `GET /key-templates`
lists consumers whose copy was edited by hand.

**Before going back to 0.7**, detach every consumer from its template: `DELETE /consumers/<name>/template`
for each, or `DELETE /key-templates/<name>?detach=true`. Consumers keep their values either way. 0.7 doesn't
start while a consumer uses a template and says `managed-keys has an unknown field`. If that has happened already,
delete the `template:` lines under `access.managed-keys` in the config file. Templates that nobody uses don't stop
0.7. It ignores them, and turns `key-templates` into a comment at the end of the file when it saves the config. To have
them again in a newer version, put the block back under `access`. Versions up to 0.6 start, but refuse all keys with
rules, see [older versions](#older-versions).

### Who answers

`GET /consumers/<name>/answers?model=<model>` says which account would answer a request of this consumer
now. It runs the code that picks for real, up to the point where a turn would be taken: nothing is sent to a
provider, no turn moves and no limit counts it. `account=<id>` shows only that account, and without `model`
the answer says which accounts the key reaches.

- `result` is `one`, `one_of` (any of `answers`, by `strategy`), `nobody`, `refused` (a rule of the key, with
  `refusal` and maybe `retry_after_seconds`), `unknown_model` or `no_model`.
- `accounts` has every account with `answers`, `reachable` (the key may use it) and `reasons`. An account can
  have several, for example `not_in_accounts` and `limit_reached`. Without a reason and without `answers`, only
  the refusal of the key stands in the way.
- About the key: `not_in_accounts`, `other_group` (the account is in another scope).
- About the account: `off`, `needs_sign_in`, `needs_verification`, `token_expired`, `plan_ended`, `resting` and
  `limit_reached` (with `until` when it is known), `model_left_out`, `model_not_offered`, `provider_not_running`, `weight_zero`, `lower_priority`.
- `conversations_stay` is true with session affinity: a conversation goes on with the account it has, so
  the answer is for a new one.
- `goes_on_with` is the model the consumer goes on with when nobody can serve the asked
  one, and `next_answers` the accounts that would answer then.
- `error_code` says why nobody can be picked. When it stops every request, such as a required plugin that
  doesn't run, it is the reason of each account, too.
- `notes` names plugins that take part in the choice or can send a request elsewhere. They aren't asked,
  because asking could change their state.

An account that rests after a 408, 500, 502, 503, 504 or 520 to 526 still answers when the key reaches nobody
else who can. The one whose rest ends first is asked, at once after its first failure and after 2 to 30 seconds while
it keeps failing. Until then it is `resting`, and `until` is when it is asked again. Accounts at a limit, signed out or
off are never asked early, and neither is any account when `transient-error-cooldown-seconds` is above 0.

A request can also wait for an account that is back soon, or move on after an error. The dry run doesn't
foresee either. The name can be a `usage_name` of `unnamed_list`, too.

### Tries

`GET /observability/requests/tries` lists requests that failed, or worked only after another account had
failed, newest first. `consumer`, `account`, `result` (can be repeated), `model`, `kind`, `request_id`, `from`, `to` (RFC 3339)
and `limit` (100 by default, 500 at most) narrow it down. `request_id` takes the whole id or its last 8 characters, as the
gateway's messages have it. `total` counts all that match. When there are more, the answer has
`next`, which goes into `before` for the following page.

```json
{"kept": 500, "requests": [
  {"request_id": "a1b2c3d4", "time": "2026-01-02T03:04:05Z", "consumer": "acme", "model": "gpt-6",
   "stream": true, "result": "worked", "duration_ms": 5300, "tries": [
     {"account": "one.json", "provider": "codex", "model": "gpt-6", "started": "2026-01-02T03:04:05Z",
      "duration_ms": 210, "error": {"kind": "rate_limited", "status": 429}},
     {"account": "two.json", "provider": "codex", "model": "gpt-6", "started": "2026-01-02T03:04:05Z",
      "duration_ms": 5080}]},
  {"time": "2026-01-02T03:00:00Z", "first_time": "2026-01-02T01:10:00Z", "count": 412, "consumer": "acme",
   "model": "gpt-6", "stream": false, "result": "refused", "duration_ms": 0, "tries": [],
   "error": {"kind": "key_rule", "status": 429, "code": "daily_token_limit_reached"}}]}
```

- `result` is `failed`, `worked`, `canceled` (the client left after a failed try) or `refused`.
- `went_on_with` is the model that answered when the consumer [went on](#going-on-with-another-model) with another one. `model` is
  the one the client asked for, and each try has its own.
- `kind` of an error is `limit_reached`, `rate_limited`, `sign_in`, `needs_verification`, `plan_ended`, `payment`, `forbidden`,
  `timeout`, `overloaded`, `server_error`, `network`, `invalid_request` or `other`. The text of an error isn't kept,
  since it can quote the request.
- A refused request reached no account: `key_rule` with the rule in `code`, `no_account` when none could
  take it, `unknown_model`. Refusals with the same consumer, error and model are one entry with `count`,
  `first_time` and the last one in `time`. After 20 models for one consumer and error, the others share an
  entry with an empty `model`.
- `model` is also empty when the name sent holds a client key, is the management key, or does not look
  like a model name: over 100 characters, spaces, or characters other than letters, digits and
  `. _ : / @ + ( ) [ ] ~ -`.
- A stream that the gateway starts again before its first byte (`bootstrap-retries`) is one entry.
- 20 tries per request are kept, `tries_left_out` counts the others. Of 500 entries, a full list drops the
  oldest one of the consumer with the most. They are saved every five seconds in the local store
  (`server.kv-store`) for 30 days.
- Token counts, Muse Code requests and live voice sessions don't show their tries.

### Usage per consumer

`GET /observability/usage/consumers?from=2026-01-01&to=2026-01-07&consumer=bot` returns `totals` per
consumer and `rows` per day, consumer and model. Days are in the gateway's time zone and both ends
count; without `from` and `to` it is the last 7 days. `input_tokens` leaves out cached tokens, so
`input_tokens`, `cache_read_tokens`, `cache_write_tokens`, `output_tokens` and `other_tokens` (tokens
a provider didn't split) add up to the total. `requests` counts upstream attempts, so a retry counts
twice. The image tool's tokens have a row of their own model without a request. Unnamed keys show as
`unnamed:<fingerprint>`, keys of a scope as `scope:<name>`, requests without a key as `other:no-key`
and those of another sign-in method as `other:login`.

A new consumer with the name of a revoked one starts at zero. The totals of the earlier one then show
as `bot#1`, the next as `bot#2`. A replaced key goes on counting for the same consumer. A pin that is
removed and made again by hand while the gateway is stopped counts as a replaced key.

Usage is recorded only while the `account-scope` plugin is active, and `recording` says whether it
is. The `usage-statistics-enabled` setting has no effect on it.

Totals are kept 400 days in the local store (`server.kv-store`), written about 10 seconds after a
request and at shutdown. `persistent` is false when there is no store, and the totals then end with
the process. A stored day holds some 6500 rows; past 4000, new models are added up under `(other)`,
then new accounts and at last new consumers. A stored day that can't be read is left out and listed in `unreadable_days`.

### Usage statistics

`GET /observability/usage/stats` answers one view in one call: `totals`, the top `groups`, and in
`rest` what the other groups add up to.

| Parameter | Meaning |
|---|---|
| `group_by` | Any of `consumer`, `account`, `model`, `provider`, `app` and `app_kind`, separated by commas. Without it there are totals only. |
| `consumer`, `account`, `model`, `provider`, `app`, `app_kind`, `upstream_host` | Count only this value. Can be repeated, up to 50 times each. An account is given by its id, or by `sha256:` and its `account_ref`. |
| `from`, `to` | Days, both included, or RFC 3339 times. The last 7 days when missing, 400 at most. |
| `bucket` | `minute`, `hour` or `day` adds `buckets` and a `series` with one value per bucket to the totals, each group and the rest. |
| `activity` | `1` adds `working_seconds` and `sessions`. |
| `tz` | The viewer's time zone, like `Europe/Paris`. |
| `order` | What decides which groups are the top ones, and their order: `tokens` (default), `requests`, `failed` or `refused`. `tokens` is what a limit counts: input, output, cache writes and unsplit tokens, without cache reads. |
| `top` | Number of groups, 10 by default, 200 at most. |

```json
{"from": "2026-01-01T00:00:00Z", "to": "2026-01-03T00:00:00Z", "bucket": "day", "timezone": "UTC",
 "utc_offset": "+00:00", "group_by": ["account"], "order": "tokens",
 "totals": {"requests": 5, "failed": 1, "input_tokens": 90, "output_tokens": 40, "cache_read_tokens": 700,
            "cache_write_tokens": 0, "other_tokens": 0, "refused": 1, "last_at": "2026-01-02T03:04:05Z",
            "avg_ttft_ms": 820, "avg_duration_ms": 5100,
            "cost_usd": "0.0018", "cache_savings_usd": "0.0025", "unpriced_requests": 0},
 "buckets": ["2026-01-01", "2026-01-02"],
 "series": {"requests": [2, 3], "failed": [0, 1], "...": []},
 "groups": [{"account": "claude-acme.json", "account_ref": "3f1c...", "account_name": "one@acme.test",
             "provider": "claude", "upstream_host": "api.acme.test", "requests": 5, "...": 0, "series": {"requests": [2, 3], "...": []}}],
 "rest": {"groups": 3, "requests": 0, "...": 0},
 "hours_since": "2026-01-01T09:00:00Z", "recording": true, "persistent": true, "unreadable": [],
 "access": "all", "cost_basis": "api_list_price"}
```

`account_ref` is the SHA-256 of the account id. `upstream_host` is where the requests of the account go
now; it is missing when the account is gone. `buckets` has every minute, hour or day of the period,
also those without a request.

`requests` counts attempts at an account, so a retry on another account counts for both, and `failed`
is part of it. `refused` counts requests that no account took: the model is unknown or none of the
key's accounts can serve it now. They have the account `(none)`. Their model is the name the client
asked for, or `(unknown)` when the gateway doesn't have it, while other rows have the name the
provider got. Usage from before accounts were recorded has the account `(unknown)`. An account that
is gone keeps its name for 400 days.

`avg_ttft_ms` (time to the first token) and `avg_duration_ms` leave out failed attempts, and are
missing or `null` when no attempt had the time.

Hours are kept for 8 days, as UTC hours, and days for 400, in the gateway's time zone. `timezone` says
which zone the buckets of an answer use. With `tz`, days are put together from hours, so this works as
long as the period starts after `hours_since`. For an earlier one the answer falls back to the
gateway's days and `timezone` says so. In a zone where midnight is not on a UTC hour, that hour counts
for the new day.

Minutes are kept in memory for 3 hours, and an earlier `from` is refused with `minutes_gone`. After a
restart they start empty, and `minutes_since` says when. An attempt counts for the minute it ended in,
while for hours and days it is the one it started in. Without `from`, `bucket=minute` gives the last 3 hours.

`sessions` and `working_seconds` come from the start of attempts only, to the minute: how long the last one of
a session took isn't in them. More than 30 minutes between two starts begin a new session. Two accounts used at the same time count once in `totals`. A day
in a `series` stands on its own, so a session over midnight counts for both days there and once in the
totals. `rest` has neither field, and a `series` has them with `bucket=day` only.

An answer has 10000 points at most, counting buckets times groups. Beyond that it is
`answer_too_large`, and hours that are gone are `hours_gone`.

### Cost

`cost_usd` is what the requests cost at list prices, whatever the plan of the account: those of the seller
or of the model's maker, see below. `cache_savings_usd` is how much less that is than without cache reads. Both are decimal text
with up to 6 places. The cost is set when a request is counted, so a later price change leaves it as it is.
Requests of a model without a price are in `unpriced_requests` and not in the cost, like
usage that versions up to 0.8 counted.

A price comes from the first of these that has one:

1. `config`: entries under `observability.usage.usage-prices`
2. `fetched`: the seller's own [price list](#price-lists-of-sellers), when that is switched on
3. `built-in`: the list of the models' makers that comes with each version

```yaml
observability:
  usage:
    usage-prices:
      - model: "acme-large-*"
        input: "3"
        output: "15"
        cache-read: "0.3"
        cache-write: "3.75"
        above:
          prompt-tokens: 200000
          input: "6"
          output: "22.5"
```

Prices are USD per million tokens. The first entry that matches wins, `*` stands for any text, and
`provider` limits an entry to one provider. `above` holds the prices of a request with a longer prompt. A
missing cache price is the input price; `cache-write-1h` and `cache-write-12h` are for longer cache
lifetimes. A cache write whose lifetime the provider didn't say has the price of the shortest one.
Fees for tools, audio and faster service levels are not part of the cost.

`GET /observability/usage/prices` lists the models used in the last 30 days:

```json
{"currency": "USD", "per_tokens": 1000000, "built_in_date": "2026-01-01", "access": "all",
 "prices": [{"model": "acme-large-1", "input": "3", "output": "15", "cache_read": "0.3", "cache_write": "3.75",
             "cache_write_1h": "3.75", "cache_write_12h": "3.75", "source": "config",
             "above": {"prompt_tokens": 200000, "input": "6", "...": ""}}],
 "unpriced": ["acme-new-1"]}
```

`source` is `config`, `fetched` or `built-in`, and a fetched price has `fetched_at`. `provider` is there only when
providers of a model differ in price. A model with prices for more than one length of prompt has the other ones
in `more_above`.

### Price lists of sellers

```yaml
observability:
  usage:
    fetch-usage-prices: true
```

With this the gateway reads the public price list of each seller in the config once a day. It knows OpenRouter,
NanoGPT, Venice and OpenUncensored, by the host of the `base-url` of an entry that is not disabled. The request is a
plain GET of a fixed address: no key, and nothing about the gateway or who runs it. It goes through `requests.proxy-url`
if there is one. This is a switch of its own, like an address under `models`: `server.remote-lookups` can stay
`false`. It is off by default, applies without a restart, and does nothing in Home mode.

The last list is kept in the local store and counts after a restart too. The first one comes about a minute after the
start. When an answer fails, is empty or has a price that is negative, no number or above 10000 USD per million tokens, the
whole answer is left out, the list before stays, and the log has one line about it. The next try is an hour later,
then after longer and longer, up to a day.

A model has the fetched price only under the id the seller uses. Routers that pick a model themselves and models paid
by request have no price. OpenRouter lists cheaper hours for a few models: the price of the other hours counts.
A price of 0 for writing to a cache is read as none, so that these tokens cost what input does.

### Compare sellers

`GET /observability/usage/prices/compare?query=deepseek%20uncensored` lists every seller and model that matches, the
cheapest first:

```json
{"currency": "USD", "per_tokens": 1000000, "query": "deepseek uncensored", "built_in_date": "2026-01-01",
 "price_lists": true, "session": {"new": 1000000, "reread": 40000000, "written": 300000}, "total": 1,
 "offers": [{"seller": "acme-ai", "upstream_host": "api.example.com", "model": "acme/ds", "other_names": ["ds"],
             "seller_model": "deepseek-v4.1-uncensored", "input": "0.1", "cache_read": "0.015", "output": "0.2",
             "session_usd": "0.76", "session_parts": {"new": "0.1", "reread": "0.6", "written": "0.06"}, "source": "fetched", "fetched_at": "2026-01-02T08:00:00Z",
             "context_tokens": 1000000, "state": "active"}]}
```

| Parameter | Meaning |
|---|---|
| `query` | Words that must all be in the names of a model: what clients ask for, the id at the seller, or the display name. Order, case, dots and dashes don't matter. Without it all models are listed |
| `new`, `reread`, `written` | Tokens of the session to compare: new input, input read again from the cache, and output. The default is a long agent session, 1000000, 40000000 and 300000 |
| `limit` | Number of offers, 50 by default. `total` counts all that match |

- `seller` is the name of the provider entry, or the provider of a login. `upstream_host` is there when the host is not
  the usual one of that provider.
- `model` is the name to ask for. `shared` says that requests for it can go to another offer as well, because several have
  the same name. A `prefix` on the provider entry gives each a name of its own.
- `cache_read_as_input` is set when the seller has no price for cached input. All input then counts at the full price.
- An offer without a known price comes last and has no `session_usd`. `free` is a real price of 0.
- `above` has the prices of longer prompts. `session_usd` doesn't use them, and new input counts at the input price also
  where writing to a cache costs more.
- `session_parts` is what `session_usd` is made of. `price_lists` says whether the lists of the sellers are read. A client
  key does not get it.
- `state` is that of the [account](#accounts) that answers soonest: `active`, `resting`, `limit_reached`, `plan_ended`,
  `needs_sign_in`, `needs_verification`, `error` or `off`, with `until` when it is known. An entry with `disabled: true` is listed as `off`. A login that is
  switched off has no models and is not listed.

### Programs

The gateway notes which program made a request: `app` is its name, like `claude-code`, `codex`, `opencode` or
`openai-python`, and `app_kind` is one of `coding-agent`, `ide`, `desktop`, `chat`, `sdk`, `automation`,
`script` and `unknown`.

**This is what a client says about itself, and any client can say anything.** It is for display. No rule,
limit or access depends on it, and none should.

`GET /observability/usage/apps` lists the programs of every consumer, or of one with `consumer=`. Requests,
tokens and cost are those of `from` to `to`, the last 30 days when missing:

```json
{"from": "2026-01-01T00:00:00Z", "to": "2026-01-31T00:00:00Z", "timezone": "UTC", "access": "all",
 "apps": [{"consumer": "bot", "app": "claude-code", "app_kind": "coding-agent", "app_version": "2.1.358",
           "recognized_by": "header", "modes": ["headless", "interactive"],
           "first_seen": "2026-01-01T09:00:00Z", "last_seen": "2026-01-30T17:00:00Z", "requests": 5, "...": 0},
          {"consumer": "bot", "app": "unknown:acme-tool:0a1b2c3d", "app_kind": "unknown", "app_version": "1.2",
           "modes": ["unknown"], "fingerprints": ["0a1b2c3d"], "...": 0}]}
```

- `app_version` is the last one seen. `modes` are how the program ran: `interactive`, `headless`, `ci`, or only
  `unknown` when it never said. These two are in this list only and can't be filtered.
- `claims` is there when a program presents itself as another, like `claude-code`. `app` is the real one then.
- `recognized_by` is `header`, `prompt`, `own_rule`, `person` or `guessed`, and missing for an unknown program.
- `ask_model:claude-code` are the questions an agent asked other models with
  [`ask_model`](mcp-server.md#ask-models-from-an-agent), with the name the agent gives itself. Without a name, and for
  the names after the 20th of a key, it is `ask_model`.
- `(not recorded)` is usage from before 0.10, from an import or from an older version that ran in between. A minute in
  which the same key, account and model also has a known program counts as working time of that program only. When its
  last request came before one of a known program, only the day or the hour is known, and `last_seen` is its start.

How a program is recognized, in this order:

1. Your own rules in `observability.usage.usage-apps`.
2. The built-in rules for the headers.
3. The start of the system prompt and the names of the tools, only when the headers name no program or no
   more than an SDK or an HTTP client. The gateway looks at a session once and remembers it, and at each request of
   a client without sessions. It reads the first 8 MB of a request.

```yaml
observability:
  usage:
    usage-apps:
      - header: "User-Agent"
        pattern: "^acme-nightly/([0-9.]+)"
        name: "acme-nightly"
        kind: "automation"
```

`pattern` is a regular expression that ignores case, and its first group is the version. The first rule that
matches wins. A header that holds a key can't be used.

The gateway doesn't store the User-Agent, other header values, the prompt or the tools. An unknown program is
`unknown:`, its product name from the User-Agent when that is a plain name, and a fingerprint: a hash of the
product name, the names of the headers and the names of the tools. A key has 20 of them at most, more count as
`unknown`.

`PUT /observability/usage/apps/<fingerprint>` with `{"name": "acme-tool", "kind": "automation"}` names such a
program, also in what was counted before. The name of a known program adds it to that one. `DELETE` takes the
name back. In a shell:

```sh
ay-gateway usage apps
ay-gateway usage apps name 0a1b2c3d acme-tool automation
ay-gateway usage apps reject 0a1b2c3d
```

#### Asking a model

The gateway can ask a model what an unknown program is. This is off until both settings are there:

```yaml
observability:
  usage:
    app-recognition:
      model: "acme-small-1"
      consumer: "app-recognition"
      per-day: 20
```

The question is a request with the key of that consumer. Its accounts, rules and limits apply, and it is in the
usage under its name. It runs beside the requests of clients and never holds one up. Each fingerprint is
asked about once, one at a time and `per-day` times a day at most, in the time zone of the gateway. A program is
asked about from its second request on, and one that counts as `unknown` without a fingerprint never is, because its
key has 20 others. When the key is refused
or the model fails, the program stays unknown and is asked about again after a day at the earliest.

This is all that is sent to the model:

- the product name of the User-Agent, without version and the rest
- the names of the headers, without their values
- up to 60 names of tools, without those of MCP servers
- the first 300 characters of the system prompt, after these are taken out: web, email and network addresses,
  paths, words with a dot inside like `acme.com` or `notes.txt`, a name with a port, what begins like a known kind
  of key (`sk-`, `ghp_`, `AKIA` and others), what follows `token`, `key`, `password`, `secret` or `auth` with `=` or
  `:`, words of 12 characters or more with letters and digits, words of 24 or more, and numbers of 5 digits or more,
  also in groups

All other words of those 300 characters are sent, also names of people, companies, projects and computers that are
ordinary words, and short passwords without such a word before them. Names of headers and tools are sent as they are.
Leave this off when that is too much.

The model has to answer with a name, a kind and that it is sure, in JSON. Any other answer changes nothing. A
guessed name shows as `guessed`. The name of a person replaces it, and one that was rejected or named by a person
is never asked about again.

### Live usage

`GET /observability/usage/live?tz=Europe/Paris&set=team:<ref>,<ref>` is a stream of server-sent events.
The first `usage` event has everything, the next ones only the parts that changed:

```json
{"at": "2026-01-02T12:34:56.789Z", "day": "2026-01-02", "timezone": "Europe/Paris", "full": true, "access": "all",
 "totals": {"today": {"requests": 5, "...": 0, "working_seconds": 540, "sessions": 1},
            "recent": {"seconds": 300, "requests": 1, "...": 0},
            "models": [{"model": "acme-large-1", "today": {"...": 0}, "recent": {"...": 0}}]},
 "sets": [{"name": "team", "today": {}, "recent": {}, "models": [], "unknown_refs": []}],
 "accounts": [{"account_ref": "3f1c...", "account_name": "one@acme.test", "provider": "claude",
               "upstream_host": "api.acme.test", "today": {}, "recent": {}, "models": []}],
 "consumers": [{"consumer": "acme-ci", "today": {}, "recent": {}}]}
```

- A `set` adds up some accounts, given by their `account_ref`. There can be 20, with names of `a-z`,
  `0-9` and `-`. `unknown_refs` lists refs that have no usage today or that the caller can't see.
- `consumers` has each key by the name `usage/stats` gives it with `group_by=consumer`, so also `scope:acme`,
  `unnamed:<fingerprint>` and `other:no-key`. All of them add up to `totals`. A refused request counts for its key.
  They have no `models`. A client key that sees only its own usage gets only its own line.
- When a name goes to a new key, the usage of the one before gets another name, like `acme-ci#1`, and an event with
  `"full": true` comes.
- `today` starts at midnight in `tz`, and then a new event with `"full": true` follows.
- `recent` is the last 5 minutes, in steps of 5 seconds. It falls to zero without new requests.
- Changes within 250 ms come as one event. A comment line comes every 15 seconds.
- The stream is never compressed: an encoder takes up to 2.6 MB of memory for as long as a stream is open.
- `event: end` with a `reason` comes before the gateway closes the stream: `shutting_down`,
  `usage_access_changed`, or the code a request of the key would get, like `client_key_paused`.

With `requests=1` the stream also sends the single requests, as events named `requests`. The `usage` events stay the
same. The first one has every request that runs and those that ended in the last 5 minutes, the next ones only what
started, moved to another account or ended. An entry with an `id` that came before replaces that one:

```json
{"at": "2026-01-02T12:34:56.789Z", "full": true, "seconds": 300, "requests": [
  {"id": "9f0c2a7be1d44c03", "started_at": "2026-01-02T12:34:51.120Z", "state": "running", "consumer": "acme-ci",
   "app": "claude-code", "account_ref": "3f1c...", "account_name": "one@acme.test", "provider": "claude", "model": "acme-large-1"},
  {"id": "41d7f3305a9be816", "started_at": "2026-01-02T12:33:02.004Z", "ended_at": "2026-01-02T12:33:09.310Z",
   "state": "failed", "reason": "rate_limited", "status": 429, "consumer": "acme-ci", "account_ref": "3f1c...",
   "account_name": "one@acme.test", "provider": "claude", "model": "acme-large-1", "input_tokens": 0, "output_tokens": 0,
   "cache_write_tokens": 0, "cache_read_tokens": 0, "cost_usd": "0"}]}
```

- `state` is `running`, `ok`, `failed` or `refused`. A refused request reached no account.
- `reason` is the `kind` of an error as in [Tries](#tries), also `no_account` and `unknown_model`. For a refused client
  key it is the code of the rule, like `daily_token_limit_reached`. `canceled`, with the state `failed` and without
  `status`, is for a client that left before the answer was complete.
- The account is left out until one is chosen. `model` is `(unknown)` until the gateway knows that it has the one the
  client asked for, and then the model the account is asked for, as in `usage/stats`.
- `app` is only there for a program that the gateway recognizes or that has a [name](#programs).
- Tokens come with the end of a request and add up all its tries. The provider can report them a moment later, and
  then the entry comes again. `cost_usd` is left out without a price or a report.
- An event with `"full": true` can come again, when names have changed. It replaces the whole list.
- Events come 4 times a second at most. 2000 requests are kept in memory. Past that the one that ended first goes,
  and never one that runs. After a restart the list is empty.
- A key that sees only its own usage gets only its own requests. Names of accounts are neutral as in `usage`, and
  whoever doesn't see accounts gets no `account_ref` and `account_name`.
- Each turn on a websocket is a request. A request for several images has an entry for each call it makes. What a
  plugin asks to make its answer is part of the request it answers.
- Token counts, Muse Code requests and live voice sessions are not in the list. A token count that a rule of the key
  refuses is.
- When the client has left and the provider doesn't react to that, a request ends 5 seconds later.

100 streams can be open, 10 per key and per person of the back office. 20 of them are kept for management,
so client keys have 80. Beyond that the answer is 429 `too_many_streams`.

### Usage for client keys

A client key can ask for usage without the management key:

| Path | Answer |
|---|---|
| `GET /v1/usage/stats` | Like `/observability/usage/stats`. |
| `GET /v1/usage/prices` | Like `/observability/usage/prices`. |
| `GET /v1/usage/prices/compare` | Like `/observability/usage/prices/compare`, with the models this key can use. |
| `GET /v1/usage/apps` | Like `/observability/usage/apps`. |
| `GET /v1/usage/live` | Like `/observability/usage/live`. |

A key sees only its own usage and `access` is `own`. A filter for another consumer or for
`upstream_host` is 403 `usage_not_allowed`. Accounts then have a neutral `account_name`, like
`claude 3f1c0a2b`, and no `upstream_host`. A key that a scope lists has no usage of its own, because the
keys of a scope are counted together, and gets a 403.

`/v1/usage/prices/compare` is about models and not about usage, so every key gets an answer. It has only the accounts
that answer the key and the model names its rules allow, no `upstream_host`, and nothing that is `off`. A `state` other than
`active` is `unavailable`.

`PUT /consumers/<name>/usage-access` with `{"access": "all"}` lets a consumer see everything, and
`{"access": "own"}` takes that back. For a key without a name it is
`PUT /unnamed-keys/<fingerprint>/usage-access` with the `index` from the same entry of `unnamed_list` or `scope_list`.
The list of consumers shows it as `usage_access`. It is kept in the local store and not in the config, stays when
the key is replaced and ends when the consumer is revoked. Setting it needs the management key or a
[person](admin-people.md) who sees the usage of everyone. Changing which keys a consumer with `all` has is for owners
and the management key, because a key that is made or kept for it sees everything too: a new key, a key under its
name again, the end of an overlap, and a name for a key without one that has `all`. Everybody else gets 409
`sees_all_usage`, also someone who sees all usage, and can still pause it, change its accounts and revoke it.

A consumer with `all` also reads the limits and the credit of every account: `GET /v1/claude/usage` and
`GET /v1/claude/credits` answer its key for all logins and `claude-console` accounts, those of other scopes too. That
is for a program that shows the state of the gateway, like a menu bar app. It reads numbers only: the key still sends
no request to an account outside its reach and does not see its models. Every other key reads the limits of the
accounts it reaches, and one of others answers 404 like one that is not there.

`GET /v1/claude/usage` of a login whose [plan ended](#accounts) answers 403 without asking Anthropic, until a request
works again or `retry_at` has passed. After that Anthropic is asked, and when it gives no numbers the answer stays the same
without `retry_at`:

```json
{"error": {"type": "plan_ended", "message": "Anthropic refuses this login: its Claude plan has ended or a payment is due",
           "retry_at": "2026-01-02T03:34:05Z"}}
```

A login that also needs a new sign-in is `needs_sign_in` in the list of accounts. Here Anthropic is asked for it as
always, so its 401 comes through.

`GET /v1/codex/usage?auth=` and `GET /v1/antigravity/usage?auth=` with the sha256 of the auth id do the same for those
logins. A Codex login whose paid plan became the free one gets the 403 `plan_ended`, without `retry_at`, until a model
answers again. The answer about Antigravity has the plan and the windows in the form of the one about Codex, and the
[state](#accounts) of the login:

```json
{"state": "active", "plan_type": "Google AI Pro",
 "rate_limit": {
   "primary_window": {"used_percent": 12.5, "limit_window_seconds": 18000, "reset_at": 1767243600},
   "secondary_window": {"used_percent": 40, "limit_window_seconds": 604800, "reset_at": 1767675600}},
 "additional_rate_limits": [{"limit_name": "Claude and GPT models", "metered_feature": "3p", "rate_limit": {
   "primary_window": {"used_percent": 100, "limit_window_seconds": 18000, "reset_at": 1767243600}}}]}
```

- `rate_limit` is the pool all Gemini models share. The others are those Google's own app shows, with its names.
- `state` comes with a 200 also when Google refuses the login, with `until` (Unix seconds) when it is known and
  `verify_url` for `needs_verification`. Limits that are not known are missing.
- Another status means the limits could not be read: 401, 403, 429 and 5xx as Google answered, 502 without an answer.

In a shell:

```sh
ay-gateway usage access acme all
ay-gateway usage access
```

`/v1/usage` answers never hold account ids. With `all` they do have account names, which can be emails.

### Import

`ay-gateway usage import FILE...` adds usage from before the gateway counted it, from the files of
Logbook. The gateway keeps running. `AY_GATEWAY_MANAGEMENT_KEY` holds the management key, or the command
asks for it, and `--url` is the address when it isn't `http://127.0.0.1:8317`.

- A record that was imported before is left out, so the command can be repeated.
- Days and hours the gateway counted itself stay as they are. The first of them, when the gateway began to
  count in the middle of a day, also gets the records that ended before it began, so an import
  after an update from a version before 0.6 leaves no gap. Every other day it
  counted a part of stays as it is, also when a version before 0.6 ran for the rest of it.
  Hours that an older version counted only as part of a day are filled, and the command names their number.
- A line longer than 64 KB, or a record with more than 20 million tokens of one kind, is skipped and counted
  as unreadable. An attempt counts with 24 hours at most.
- `--fill-cost` gives cost and working time to days that versions 0.6 to 0.8 counted. Requests and tokens
  stay as they are, and a request gets the cost of one record of the same account and model. When
  several consumers used both on the same day, the cost is split by their tokens and the
  working time counts for the consumer `(unknown)`.
- Tokens are split like those the gateway counts: input without cache, and output with reasoning. The provider
  of a record says how. Copilot and plugins can answer in more than one format, so there a record
  counts as Claude's when its model is a Claude one or it has more cache than input.
- `--replace` puts the files in place of everything imported before, to correct an import made with 0.9.0,
  which counted the cached tokens of OpenAI-style providers twice. Give it all the files again, and
  `--keep-unknown` if it was used. What the gateway counted itself stays. The change is
  written in one step at the end, so a run that stops changes nothing and can be repeated. A day
  of which earlier records are missing in the files stays as it was, and the command names it. Costs from an earlier
  `--fill-cost` are corrected too, exactly when the prices are the same as then.
- Records of accounts the gateway doesn't know are left out and counted. `--keep-unknown` imports them
  with the account `(unknown)`.
- Imported usage has the prices of today and the consumer `(unknown)`, as the files don't say which key
  was used. Records from the last 8 days also count for hours.

The command sends `POST /observability/usage/import` with one JSON record per line, 50000 lines or 32 MB
at a time, with `unknown_accounts=keep` and `fill_cost=1` for the options. A replacement begins with
`replace=start`. The answer has an id in `replace`, the next requests send it as `replace=<id>`, and the last one,
which can be empty, adds `finish=1`. The gateway keeps the parts in memory for 30 minutes after the last request. When it
doesn't know the id any more, the answer is 409 `not_replaced`.

### Going back to an older version

Versions 0.6 to 0.8 show and continue the usage without cost, working time and imported records. These
stay in the store and are back after an update. What the older version counted meanwhile has tokens
but no cost. Versions before 0.6 don't count usage and leave it alone. Whole days that
one of them ran can be imported later, but what it did on a day this version counted a part of can't: the
day of the change to it and the day of the change back stay incomplete. Older versions ignore
`usage-prices`. When one of them saves the config, the block becomes a comment at the end of the file
and has to be put back by hand.

### Limits history

`GET /observability/usage/limits?from=2026-01-01&to=2026-01-07&account=claude-acme.json` returns how
much of each limit window was used, for the last 7 days unless `from` and `to` say otherwise:

```json
{"columns": ["time", "used_percent", "resets_at"], "timezone": "UTC", "limits": [
  {"account": "claude-acme.json", "account_name": "one@acme.test", "provider": "claude", "window": "5h",
   "points": [[1767225600, 12.5, 1767240000], [1767226200, 14, 1767240000]]}]}
```

The gateway learns this from the answers of Claude, Codex and Devin, so an account without traffic has
no new points, and other providers have none. A value is noted every 10 minutes at most and only when
it changed, and kept for 35 days. `resets_at` is 0 when it isn't known. Days are UTC. A window has 500
points at most, fewer with more than 20 windows; the lowest and highest of each stretch stay.

### When a limit runs out

`GET /observability/usage/forecast` works out for each limit in that history when it is used up:

```json
{"at": "2026-01-02T16:14:00Z", "unreadable": [], "forecasts": [
  {"account": "claude-acme.json", "account_name": "one@acme.test", "provider": "claude", "window": "7d",
   "used_percent": 95, "seen_at": "2026-01-02T16:10:00Z", "resets_at": "2026-01-03T08:17:00Z",
   "state": "runs_out", "runs_out_at": "2026-01-02T18:34:00Z", "percent_per_hour": 2.1}]}
```

The speed is what was used in the last fifth of the window (1 hour of `5h`, 34 hours of `7d`), but not from before the window
began. It is carried on evenly. `state` is `runs_out` (before the reset), `lasts`, `used_up` or `unknown` with a `reason`:
`too_little_data` (fewer than 3 values, or over less than a third of that time), `window_over`, `no_reset_time` or
`unknown_window`. A limit that was last seen before the [plan ended](#accounts) is left out.

## State of the gateway

`GET /gateway` answers with `started_at`, `version`, the number of `keys` and `accounts`, and:

- `added_ms_p95`: 95 of 100 requests spent at most this long in the gateway before they went to a provider. It is made of the
  last `added_requests`, up to 1000, and left out below 20. Only the first try of a request counts. The time starts when an
  account is chosen for the first time, so reading the request isn't in it.
- `rules`: `state` is `running`, `off` (every key reaches every account), `closed` (off, but in `plugins.require`: nobody gets
  in), `refused` (it runs but doesn't take its config: nobody gets in) or `not_set_up` (off, and there is nothing to enforce).
  `since` says when it stopped running. With `since_exact: false` the gateway found it so at its start, and it may be older.
  `unchecked_requests` counts what was let through since then while `off`. Both outlast a restart when the local store is on.
- `paused`: null, or `at` and `by` of a pause of all keys.

`POST /access/rules/start` sets `plugins.enabled` and `plugins.configs.account-scope.enabled` and answers once the plugin runs.
If it doesn't, the config goes back to what it was. The codes are `rules_running`, `plugin_missing`, `invalid_rules`,
`restart_needed` (the plugin crashed and only a new process loads it again) and `not_applied`.

`PUT /access/pause` refuses every client key with 403 `client_key_paused`, the gateway's own included, also after a restart and
for keys made later. Open websockets close, plain requests under way finish. It writes `access.keys-paused` and touches no key,
so `DELETE /access/pause` brings back exactly what was before: a key with a pause of its own stays paused. Versions
before 0.11 don't know the block. They let the keys in again.

## Models a key can use

`GET /v1/models` lists only the models that at least one account of the key offers: those of its pin or scope, and for every
other key those of the default scope. While `account-scope` is required but doesn't run, or refuses its config, the list is
empty, as every request would fail. Without the plugin and with nothing that requires it, everybody gets the whole list.
`/v1beta/models` and `/muse-code/models` follow the same rule.

`GET /models` of the management API has every model with its `accounts`, `other_names`, the `keys` that can use it and its `price`.
`id` is the name of the model at its provider. `asked_as` of an account has the names a request can use there: when an
alias replaces the model's own name, `id` isn't one of them. `left_out` has the accounts that leave the model out, and
`off` is true when no other account has it: it stays in the list, so that it can be switched on again. `?consumer=<name>` shows the list as that key gets it.

## Audit trail

`GET /observability/audit?limit=100&front=mcp&target=bot&since=2026-01-01T00:00:00Z` lists management
changes, newest first:

```json
{"enabled": true, "missed": 0, "entries": [
  {"time": "2026-01-02T03:04:05Z", "front": "mcp", "method": "DELETE",
   "route": "/v8/management/consumers/:name", "target": "bot", "status": 200, "result": "ok"}
]}
```

`detail` says what a route alone does not: the rules a change set, the end of an overlap, `disabled` or
`enabled` for an account that was asked to be switched off or on, and `unnamed:<fingerprint>` for the
key a new consumer took over.

`person` and `person_id` say who made a change in the back office, when they signed in as a
[person](admin-people.md). Without them it was the management key. The lines about people, roles and sign-ins have a
`route` below `/admin/api`. For people, refusals are limited and what changes nothing has no line, see
[History](admin-people.md#history). `with_ai` is true for a change that [Ask AI](ask-ai.md) prepared and
this person accepted.

`front` is `mcp` for the gateway's own MCP tools. Other callers can name themselves `web`, `cli` or
`ay-bar` in an `X-Ay-Front` header, and are `api` otherwise. Since they share one management key,
that name is a claim. Reads aren't recorded, except credential downloads and the ones that start a
sign-in. Bodies, keys and tokens never are. When a line can't be written the change stays, its answer
has an `X-Ay-Audit-Warning` header and, if it is a JSON object, an `audit_warning` field. The list
then shows a `warning` and in `missed` the number of lines lost since the gateway started.

The file is `admin-audit.jsonl` next to `kv.db`; at 5 MiB it moves to `admin-audit.jsonl.1` and
replaces the older one.

## OAuth

The login URL is shared by all providers. Set the required `provider` query
parameter to `claude`, `codex`, `antigravity`, `kimi`, `kimi-ai`, `xai`, `devin`,
`copilot`, `meta`, or a registered plugin provider ID. For example:

```http
GET /v8/management/oauth/auth-url?provider=codex
Authorization: Bearer <management-key>
```

Keep any provider-specific login parameters in the query string. To target recovery
at a specific existing credential, pass `name` (or `auth_index`) via query parameter
or POST JSON body; authenticating a different account will be rejected rather than
overwriting or clearing the target credential's recovery state. By default, post-login
inference verification is not executed automatically to avoid unexpected token
consumption; operators may explicitly opt in by passing `verify: true` (and optional
`verify_model`) when starting the targeted login, or trigger verification explicitly
after adoption via `POST /v8/management/credentials/verify` (`{"name":"<file>","model":"<optional-model>"}`).
For a login without a target, `start_off: true` in the POST body makes an account that is not on the
gateway yet start disabled; one that is there keeps its state, except a Codex account, which a sign-in turns on.
A Codex account keeps its file, whatever plan is in the name. `github_host` (`acme.ghe.com`) signs in to
Copilot on a company's own GitHub. Once a login is `ok`, the status also has `account_id` and
`account_new`, which is false when the login renewed an account that was there.
The login response includes the authorization URL and a session `state` (plus `target_auth_id`
when targeted). Use that state for status queries and cancellation.

Callbacks accept `provider`, `state`, `code`, and `error` as GET query parameters
or POST JSON fields. POST also accepts `redirect_url` containing the complete
callback URL. If `provider` is omitted, it is inferred from the pending state;
an explicit provider must match that state. Poll until the status is `ok` or
`error`; `wait` means the login is still pending. Callback acceptance alone does
not mean credential exchange and persistence have completed.

Import uses `POST /v8/management/oauth/import?provider=vertex`. The `provider`
query parameter is required; Vertex is currently the supported import provider.

### Sign in with ChatGPT (SIWC) binding

SIWC is a second credential partition of an existing Codex credential, not a new
provider. This flow is available only in standalone CPA with local file-backed
Codex OAuth credentials. Home mode and non-file storage backends are not supported.

Start a binding with management authentication:

```http
POST /v8/management/oauth/siwc/bind
Authorization: Bearer <management-key>
Content-Type: application/json

{"name":"codex-example.json"}
```

`name` identifies an existing managed credential by its ID or file name; it is not
an arbitrary filesystem path. The credential must contain nonempty outer Codex
access and refresh tokens. A successful start returns:

```json
{
  "status": "ok",
  "url": "https://auth.openai.com/api/accounts/authorize?...",
  "state": "<random-state>",
  "flow": "siwc_bind",
  "expires_in": 300
}
```

Opening the returned URL starts authorization. Its redirect URI is fixed to
`http://127.0.0.1:1455/auth/callback`. This endpoint does not start a listener on
port 1455: for remote deployments, paste the complete URL from the browser address
bar, even if the loopback page cannot be reached, and submit it to the server:

```http
POST /v8/management/oauth/callback
Content-Type: application/json

{"provider":"codex","redirect_url":"http://127.0.0.1:1455/auth/callback?state=<state>&code=<code>&client_id=<issued-client-id>"}
```

The v8 callback also accepts `state`, `code`, and `client_id` directly as POST JSON
fields or GET query parameters. SIWC requires the **issued** `client_id` from the
callback; the authorization URL's `dynamic_agent_client` is not a substitute.
Error callbacks can supply `error` instead of `code` and `client_id`. Conflicting
parameters are rejected. The target, PKCE verifier, device ID, and redirect URI
are retained on the server and cannot be changed by a callback. Callback values
are handed directly to the SIWC session rather than written to legacy callback
files. Neither callbacks nor status responses return tokens.

Poll `GET /oauth/status?state=<state>` until `ok` or `error`. `wait` means binding
has not completed, including while tokens are being exchanged. Success means the
new `siwc` partition and `use_siwc=true` have been saved and published to the auth
manager. Other credential fields are retained. Rebinding explicitly replaces the
SIWC partition and reuses a valid existing device ID.

`DELETE /oauth/session?state=<state>` cancels a pending binding. Cancellation that
wins the commit gate prevents saving a late token response; cancellation after
commit returns `cancelled:false`. Duplicate callbacks and a second pending binding
for the same credential return `409`. Missing targets return `404`; ineligible
targets and incomplete callbacks return `400`. Deleting or replacing the target
through the v8 credential API invalidates its pending binding. An old server
returns `404` for the start endpoint; clients must not fall back to ordinary Codex
login. Sessions are process-local, expire after five minutes, and do not survive
restart; deployments with multiple independent instances require session affinity.

Query local SIWC status for a Codex credential with `GET /v8/management/oauth/siwc/status?name=<name>` (or `?auth_index=<auth_index>`). The endpoint reads local credentials and runtime rejection state without triggering refresh or upstream verification requests, and returns `{"status": "off" | "valid" | "invalid"}`.

For Codex entries, `GET /credentials` includes these non-secret summary fields:

| Field | Type | Meaning |
| --- | --- | --- |
| `siwc_bind_supported` | boolean | This credential is eligible for the binding flow. Missing means unsupported. |
| `use_siwc` | boolean | Requests are configured to use the nested SIWC credential. |
| `siwc_status` | string | Local SIWC status: `off`, `valid`, or `invalid`. |
| `siwc_bound` | boolean | SIWC access token, refresh token, and issued client ID are present; not a live validity check. |
| `siwc_expires_at` | optional RFC3339 string | Stored SIWC expiration, when available. |
| `access_token_expires_at` | optional RFC3339 string | Active access token expiration deadline, when available. |
| `next_refresh_after` | optional RFC3339 string | Next scheduled automatic refresh check, when in the future. |
| `requires_sign_in` | boolean | Automatic renewal failed with a terminal grant rejection and independent sign-in is required. |
| `renewal_state` | string | Renewal lifecycle state: `sign_in_required`, `expired_sign_in_required`, `retry_scheduled`, `awaiting_first_renewal`, or `renewal_verified`. |
| `recovery_stage` | string | Post-login runtime adoption and verification stage: `sign_in_required`, `quota_blocked`, `loaded`, `inference_verified`, or `renewal_verified`. |
| `adopted` | boolean | Whether the current credential version is loaded in the running auth manager. |
| `inference_verified` | boolean | Whether the current credential version has completed an inference response. |
| `renewal_verified` | boolean | Whether the current credential version has completed an automatic refresh cycle. |
| `refresh_error` | optional object | Sanitized last refresh failure (`code`, `message`, `http_status`) with no tokens, codes, or URLs. |
| `next_action` | optional string | Required operator recovery action (`sign_in` when `requires_sign_in` is true). |
| `recovery_hint` | optional string | Operator guidance explaining instance-scoped OAuth recovery when `requires_sign_in` is true. |
| `renewal_event` | optional object | Deduplicated structured event (`renewal_sign_in_required`) for terminal renewal failures. |

The v0 callback and credential-list contracts are unchanged. SIWC activation,
unbinding, and standalone SIWC credential creation are not separate management
operations in this release.

## v0 compatibility

The `/v0/management` endpoints keep their original paths and payloads. In
particular, `GET /v0/management/config` does not add `server-id` to its JSON.
Existing contracts include
provider-specific OAuth login URLs, callbacks, status queries, and cancellation.
For example, `GET /v0/management/codex-auth-url` and
`GET /v8/management/oauth/auth-url?provider=codex` start the same login flow.

Legacy flat configuration endpoints such as `/debug`, `/request-retry`, and
`/codex-api-key` exist under `/v0/management` only.
`/v0/management/api-keys` continues to manage client authentication keys; the v8
equivalent is `/v8/management/config/access/api-keys`.

Legacy-only configuration files keep their layout until a successful v8
configuration write. When both layouts specify a field, the new field takes
precedence and its legacy equivalent is removed. V0 setters keep legacy-only
files in their original layout; existing v8 files are saved in the latest v8
layout. `PUT /v0/management/config.yaml` still replaces the complete file and
accepts legacy, new, or mixed layouts, normalizing v8 documents on save.

Plugin OAuth uses the shared v8 login endpoint. Other plugin-defined HTTP
extensions retain their declared `/v0/management` routes.
