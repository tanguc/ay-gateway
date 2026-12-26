# Upgrading to 0.11

The config and the store of 0.6 to 0.10 work as they are, and the config file stays as it is until something is
changed. One thing to check before the update: **if you open the back office, the management API or `/mcp` under a
name**, that name has to be one the gateway knows as its own, or these routes answer 421 `unknown_host` under it. The
model routes (`/v1/...`) and `/healthz` answer under every name, as before.

| How the admin routes are reached | After the update |
|---|---|
| `127.0.0.1`, `localhost`, any IP address of the machine | as before |
| an SSH tunnel to `127.0.0.1` or `localhost`, which is how `ay` reaches a gateway on another machine | as before |
| the machine's own name, a name of the gateway's certificate, `server.host` when it is a name, `management.people.address` | as before |
| a name behind a proxy on another machine that is in `server.trusted-proxies` | as before |
| a name behind a proxy on the gateway's own machine (`127.0.0.1` or `::1` in `server.trusted-proxies`) | 421 until the name is in `management.hosts`; the names of the third row go on working |
| a name behind a proxy that is not in `server.trusted-proxies` and keeps the `Host` it was asked under, on the same machine too | 421 until the name is in `management.hosts` |
| a name that points straight at the gateway, in DNS or in a hosts file | 421 until the name is in `management.hosts` |

Who has to add a name: everybody who reaches these routes under a name directly, and **everybody whose proxy runs on
the gateway's own machine**, so with `127.0.0.1` or `::1` in `server.trusted-proxies`, like Caddy, nginx or a tunnel
next to the gateway. Such a proxy has the address of every page and program on that machine, so it does not answer for
its names: add each name it serves the back office under, unless it is `management.people.address` or another name
from the table already. The name counts in `Host` and, when the proxy sends it, in `X-Forwarded-Host`. With such a proxy the Redis protocol on
the gateway's port also stops treating a connection from this machine as local: it needs `allow-remote: true` and the
management key, and the key a launcher passes for this machine alone does not open it.

The answer and a line in the log name the setting. It is a list, and it applies without a restart:

```yaml
management:
  hosts: ["gateway.lan"]
```

In a config that still has the layout from before `config-version: 8`, the same list goes under `remote-management`.
`ay` prints the 421 with its message when its address for the gateway is such a name.
See [names of the gateway](admin-page.md#names-of-the-gateway).

A second one, for programs that show limits or credits, like ay-bar: **the key of ay-bar needs usage access `all`
to show the accounts of other scopes** (`ay-gateway usage access <consumer> all`, or the key's dialog on the page). A
key with it reads the limits and the credit of every account and still sends no request there. Without it: **`GET /v1/claude/usage` and `GET /v1/claude/credits` answer a
client key only for accounts that key reaches**, like its requests. Up to 0.10 every client key could read them for
every account. A login of others now answers 404 like one that is not there, and the list of credits leaves out what
the key does not reach. A `claude-console` account has no login file: it counts as the account `claude-console:<name>`,
which is in the default scope unless a scope lists it.

- A key without a pin, like the one the installer makes for ay-bar, reads the logins and the `claude-console` accounts
  of the default scope, and none of another scope.
- A key with a pin or with a scope of its own reads only what that lists. For its credits the id has to be in its
  `credentials`, or in `shared` for a pin in another scope:

```yaml
pins:
  status-bar:
    credentials: ["claude-*", "claude-console:work"]
```

A key reads the limits of an account it sends no requests to only with usage access `all`, which is for every
account at once.

Without `account-scope` nothing changes.

A third one: **the control panel at `/management.html` is gone.** Earlier versions downloaded it from another
project's releases and served it. The gateway no longer downloads it and `/management.html` answers 404, also when the
file is still there. Use the back office at `/admin`. You can delete `static/management.html` next to the config. The
settings `management.disable-control-panel`, `disable-auto-update-panel` and `panel-github-repository` are ignored, and
the next save of the config removes them. The management API has not changed.

A fourth one, for providers behind an address of your own: **the gateway no longer follows a provider's redirect to
another host, port or scheme with the key or the request**. Up to 0.10 only `Authorization` was left out there, and
`x-api-key`, `x-goog-api-key`, configured `headers` and the body went along. A request with a body now ends with the
provider's redirect as its answer (a 307 or 308). A download (a `GET`) is still followed, without the headers of the
first request. Redirects on the same host, port and scheme work as before. So a `base-url` with `http://` whose host
sends everything on to `https://` has to be written with `https://`, and one that sends on to another host has to name
that host. The file of a video (`GET /v1/videos/{id}/content`) is no longer fetched from this machine or a private
network unless the account's own `base-url` is there too, see [Provider keys](admin-page.md#provider-keys).

A fifth one: **model lists now come with each release.** Up to 0.10 the gateway fetched them from
`raw.githubusercontent.com` and `models.router-for.me` at start and every 3 hours, and looked up the current client
versions of Antigravity and Grok. It no longer does either by itself: it uses the lists and versions the release was
built with, so a new model shows up with the next update. Set `server.remote-lookups: true` to fetch them every 3
hours as before:

```yaml
server:
  remote-lookups: true
```

In a config that still has the layout from before `config-version: 8`, it is `remote-lookups: true` at the top level.
The setting applies without a restart. A source you set yourself under `models` (`catalog`, `codex-catalog`,
`devin-catalog`) is read as before, with or without it. A source at a link-local or cloud metadata address is not
fetched, and neither is a redirect that leads to one. `POST /models/refresh` answers `skipped` for a list that has
no source of its own while the setting is off. See
[what the gateway contacts on its own](../README.md#what-the-gateway-contacts-on-its-own).

For a group of `api-keys.openai-compatibility` with a `proxy-url` of its own: **the proxy of the group now counts**,
for each of its keys that has none, as it does for the other providers. Up to 0.10 it was read by nobody: the requests
went out without it, and every change through the API or the page answered 422 `invalid_config`. Take the line out if
these keys should go on without a proxy. The ids of the accounts stay as they are, so pins and pools still fit.

For clients that read error texts: **an error no longer says where the request went**. When a provider can't be
reached, the client gets the reason (`dial tcp: connect: connection refused`, `dial tcp: lookup: no such host`) without
the method and the address in front of it, and without the host, the port or the name server of the connection. This
holds for errors in a stream as well. The whole error is in the gateway's log as `request to a provider failed`, with a
login and the values of a query blanked. The 503 `auth_not_found` and `auth_unavailable` keep status and type and name the model only:
`no auth available (model=...)`. The providers, which are account names for bought keys, are in the log.

In the back office the same holds for a [person](admin-people.md) who is no owner: the test of an account, a
sign-in that failed, the last failure shown with an account, a cooldown that could not be reset and the limits of a
login that could not be asked say the reason without host, port or address, and the answer of `POST /models/refresh`
leaves out where a list comes from. Owners and the management key read the whole text. A client key reads the reason
only from `GET /v1/claude/usage` and `GET /v1/claude/credits`.

With `account-scope`: **a model that only accounts outside the reach of a key have is an unknown model for that
key**, in every format, like in its model list: 400 `unknown provider for model ...` where it was 503
`auth_not_found`. A model of the key's own accounts that none of them takes right now stays a 503.

With `account-scope`: **a key reaches its own accounts wherever the client puts it**, in `Authorization`, `x-api-key`,
`x-goog-api-key`, `?key=` or `?auth_token=`. Up to 0.10 a key in the query string got a 500
`account_scope_unplaceable` on most routes. On realtime calls (`/v1/live`, `/v1/realtime`), `/v1/alpha/search` and
`/muse-code` it got an account of the default scope, whatever the key could reach, and so did a realtime client secret
(`ek_...`). A client secret now gets the accounts of the key it was made with, as they are at the time of the call.

## What is new

- [Pools](management-api-v8.md#pools): named sets of accounts that several client keys use, with an order of their
  own and, if you turn it on, other models to go on with. `ay-gateway pools` does the same from a terminal.
- Several keys for one address in the OpenAI format can have a [rank](management-api-v8.md#accounts) each.
  `ay-gateway accounts` lists plans and bought keys and sets ranks.
- The accounts or the pool of a key can be [taken back](management-api-v8.md#taking-a-change-of-accounts-back).
- Key templates go on working. For new setups use pools.

`account-scope` doesn't need an update.

## Going back

0.10 starts on the config and the store as 0.11 leaves them. In short: client keys that use a pool are refused by older
versions, all others work. See [going back to 0.10](management-api-v8.md#going-back-to-010) for the keys and
[updating from passkeys](admin-people.md#updating-from-passkeys) for the people.

- Keep a copy of the config file and of `admin-people.db` before you go back. 0.10 leaves out what it does not know the
  first time it saves either of them.
- A consumer that uses a pool gets 401 `Invalid API key`. Its rules are with the pool, so 0.10 does not have them either.
- All keys paused together (`access.keys-paused`) is not known to 0.10: **every key works again there**.
- Notes of keys, `management.hosts`, the settings of Ask AI and `server.supervised` have no effect in 0.10.
- `server.remote-lookups` is not known to 0.10: it fetches the model lists and client versions again, whatever the
  setting says.
- A replaced admin key stays the admin key.
- People sign in with their passkeys again. Passwords are gone from the file after the first change of a person in
  0.10, so after the next update everyone needs a link again.
- When 0.10 saves the config, with a new key or an `ay login`, the settings it does not know leave their place: they
  become comments at the end of the file, each under its full name like `access.pools`. **When the file ends with a
  comment block already, 0.10 drops them without a comment.** That is the case after any earlier version turned
  something into a comment there. They are still in the copy you kept, and in the file from before that save in the
  folder `config.yaml.history` next to the config.
- After the next update nothing comes back by itself: consumers of a pool stay refused, and the names in
  `management.hosts` answer 421 again, until the blocks are back under `access`, `management` and `server`. The gateway
  takes them without a restart.
