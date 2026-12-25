# Upgrading to 0.11

The config and the store of 0.6 to 0.10 work as they are. One thing to check before the update: **if you open the back
office, the management API or `/mcp` under a name** that is not `localhost`, the machine's own name, a name of the
gateway's certificate or `management.people.address`, add it to the new list `management.hosts`, or these routes answer
421 `unknown_host` under it. By IP address nothing changes, and neither behind a proxy that is in
`server.trusted-proxies`. See [names of the gateway](admin-page.md#names-of-the-gateway).

```yaml
management:
  hosts: ["gateway.lan"]
```

A second one, for programs that show limits or credits: **`GET /v1/claude/usage` and `GET /v1/claude/credits` answer a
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

A third one: **the control panel at `/management.html` is gone.** Earlier versions downloaded it from another
project's releases and served it. The gateway no longer downloads it and `/management.html` answers 404, also when the
file is still there. Use the back office at `/admin`. You can delete `static/management.html` next to the config. The
settings `management.disable-control-panel`, `disable-auto-update-panel` and `panel-github-repository` are ignored, and
the next save of the config removes them. The management API has not changed.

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
