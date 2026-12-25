# Upgrading to 0.11

The config and the store of 0.6 to 0.10 work as they are. One thing to check before the update: **if you open the back
office, the management API or `/mcp` under a name** that is not `localhost`, the machine's own name, a name of the
gateway's certificate or `management.people.address`, add it to the new list `management.hosts`, or these routes answer
421 `unknown_host` under it. By IP address nothing changes, and neither behind a proxy on another machine that is in
`server.trusted-proxies`. See [names of the gateway](admin-page.md#names-of-the-gateway).

Who has to add a name: everybody who reaches these routes under a name directly, and **everybody whose proxy runs on
the gateway's own machine**, so with `127.0.0.1` or `::1` in `server.trusted-proxies`, like Caddy, nginx or a tunnel
next to the gateway. Such a proxy has the address of every page and program on that machine, so it does not answer for
its names: add each name it serves the back office under, unless it is `management.people.address` or another name
from the table already. The name counts in `Host` and, when the proxy sends it, in `X-Forwarded-Host`. With such a proxy the Redis protocol on
the gateway's port also stops treating a connection from this machine as local: it needs `allow-remote: true` and the
management key, and the key a launcher passes for this machine alone does not open it.

```yaml
management:
  hosts: ["gateway.lan"]
```

A second one, for programs that show limits or credits, like ay-bar: **the key of ay-bar needs usage access `all`
to show the accounts of other scopes** (`ay-gateway usage access <consumer> all`, or the key's dialog on the page). A
key with it reads the limits and the credit of every account and still sends no request there. Without it: **`GET /v1/claude/usage` and `GET /v1/claude/credits` answer a
client key only for accounts that key reaches**, like its requests. Up to 0.10 every client key could read them for
every account. A login of others now answers 404 like one that is not there. A `claude-console` account has no login
file: it counts as the account `claude-console:<name>`, which is in the default scope. A key with a pin or with a scope
of its own reads its credits once that id is in its `credentials` (in `shared` for a pin in another scope):

```yaml
pins:
  status-bar:
    credentials: ["claude-*", "claude-console:work"]
```

Without `account-scope` nothing changes.

A third one, for providers behind an address of your own: **the gateway no longer follows a provider's redirect to
another host, port or scheme with the key or the request**. Up to 0.10 only `Authorization` was left out there, and
`x-api-key`, `x-goog-api-key`, configured `headers` and the body went along. A request with a body now ends with the
provider's redirect as its answer (a 307 or 308). A download (a `GET`) is still followed, without the headers of the
first request. Redirects on the same host, port and scheme work as before. So a `base-url` with `http://` whose host
sends everything on to `https://` has to be written with `https://`, and one that sends on to another host has to name
that host.

For a group of `api-keys.openai-compatibility` with a `proxy-url` of its own: **the proxy of the group now counts**,
for each of its keys that has none, as it does for the other providers. Up to 0.10 it was read by nobody: the requests
went out without it, and every change through the API or the page answered 422 `invalid_config`. Take the line out if
these keys should go on without a proxy. The ids of the accounts stay as they are, so pins and pools still fit.

For clients that read error texts: **an error no longer says where the request went**. When a provider can't be
reached, the client gets the reason (`dial tcp: ...: connection refused`) without the method and the address in front
of it. The whole error is in the gateway's log as `request to a provider failed`, with a login and the values of a
query blanked. The 503 `auth_not_found` and `auth_unavailable` keep status and type and name the model only:
`no auth available (model=...)`. The providers, which are account names for bought keys, are in the log.

With `account-scope`: **a model that only accounts outside the reach of a key have is an unknown model for that
key**, in every format, like in its model list: 400 `unknown provider for model ...` where it was 503
`auth_not_found`. A model of the key's own accounts that none of them takes right now stays a 503.

## What is new

- [Pools](management-api-v8.md#pools): named sets of accounts that several client keys use, with an order of their
  own and, if you turn it on, other models to go on with. `ay-gateway pools` does the same from a terminal.
- Several keys for one address in the OpenAI format can have a [rank](management-api-v8.md#accounts) each.
  `ay-gateway accounts` lists plans and bought keys and sets ranks.
- The accounts or the pool of a key can be [taken back](management-api-v8.md#taking-a-change-of-accounts-back).
- Key templates go on working. For new setups use pools.

`account-scope` doesn't need an update.

## Going back

See [going back to 0.10](management-api-v8.md#going-back-to-010). In short: client keys that use a pool are
refused by older versions, all others work.
