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
| a name behind a proxy that is in `server.trusted-proxies` | as before |
| a name behind a proxy that is not in `server.trusted-proxies` and keeps the `Host` it was asked under, on the same machine too | 421 until the name is in `management.hosts` |
| a name that points straight at the gateway, in DNS or in a hosts file | 421 until the name is in `management.hosts` |

The answer and a line in the log name the setting. It is a list, and it applies without a restart:

```yaml
management:
  hosts: ["gateway.lan"]
```

In a config that still has the layout from before `config-version: 8`, the same list goes under `remote-management`.
`ay` prints the 421 with its message when its address for the gateway is such a name.
See [names of the gateway](admin-page.md#names-of-the-gateway).

A second one, for programs that show limits or credits: **`GET /v1/claude/usage` and `GET /v1/claude/credits` answer a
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

There is no way to let a key read the limits of an account without letting it send requests there.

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

0.10 starts on the config and the store as 0.11 leaves them. In short: client keys that use a pool are refused by older
versions, all others work. See [going back to 0.10](management-api-v8.md#going-back-to-010) for the keys and
[updating from passkeys](admin-people.md#updating-from-passkeys) for the people.

- Keep a copy of the config file and of `admin-people.db` before you go back. 0.10 leaves out what it does not know the
  first time it saves either of them.
- A consumer that uses a pool gets 401 `Invalid API key`. Its rules are with the pool, so 0.10 does not have them either.
- All keys paused together (`access.keys-paused`) is not known to 0.10: **every key works again there**.
- Notes of keys, `management.hosts`, the settings of Ask AI and `server.supervised` have no effect in 0.10.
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
