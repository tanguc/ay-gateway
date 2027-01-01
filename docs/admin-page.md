# Back office

`http://127.0.0.1:<port>/admin` is a small page for the daily work on a gateway. It is part of the
binary and loads nothing from anywhere else. Sign in with the management key (`management.secret-key`).
The API behind it also knows [people with roles and passwords](admin-people.md).

- **Consumers**: every client key with its accounts, tokens and last use. Make one, change its
  accounts, replace its key, revoke it. See [Keys made elsewhere](#keys-made-elsewhere) for the rest.
- **Accounts**: every signed-in account with its state, limits and consumers. Switch one on or off,
  or [sign in to it again](#signing-in-again). Under More: a test request (it uses a few tokens and
  is sent on a click only), its models, clear its cooldown, its settings (note, priority, weight,
  proxy, model names, left-out models), remove it.
- **Providers**: the [provider keys](#provider-keys) of the config. Add, replace, switch, test, remove.
- **Activity**: tokens by day, consumer and model, and the changes made to the gateway.
- **Logs**: [failed requests, warnings and errors](#logs), newest first, by account and consumer.
- **Prices**: what a session costs with each model at each seller, the cheapest first, with a session size of your
  own. The prices come from [the comparison](management-api-v8.md#compare-sellers). An owner switches the daily price
  lists on under Settings, Logs and privacy.
- **Settings**: routing, retries, cooldowns, logs, and plugins with the settings they describe. Groups
  are only shown, and so is what decides who gets in: `allow-remote`, `admin-page`,
  the address, `account-scope`, `plugins.require` and `request-log`.

The API behind it also has [Ask AI](ask-ai.md), a chat that answers questions and prepares changes. It is off by default.

## Where it opens

| `management.admin-page` | |
|---|---|
| `local` (default) | this machine only, also when `allow-remote` is on |
| `remote` | wherever `management.allow-remote` lets management calls in. Put TLS in front |
| `remote`, with people | on other devices for people with a password, see [When it opens on other devices](admin-people.md#when-it-opens-on-other-devices) |
| `off`, or anything else | nowhere, `/admin` answers 404 |

The API can [open and close it](admin-people.md#open-to-other-devices) and [replace the management
key](admin-people.md#replace-the-admin-key), and [restart the gateway](admin-people.md#restart). The setting applies without a restart. Without a management key there is no page.

**Behind a proxy.** A request counts as coming from this machine when its connection does and no proxy
shows in it. It is refused in `local` mode when it has

- an address other than `127.0.0.1` or `::1` in `X-Forwarded-For` or `X-Real-Ip`, or
- a `Forwarded`, `Via`, `X-Forwarded-Host`, `X-Forwarded-Proto`, `X-Forwarded-Port` or `Cf-Connecting-Ip`
  header, whatever is in it.

The proxy has to send the client's address in `X-Forwarded-For`. One on this machine that adds no header
at all can't be told from a local browser: everyone who reaches it counts as this machine. Set
`admin-page: off` behind such a proxy.

In `remote` mode, list the proxy in `server.trusted-proxies` (addresses or ranges, needs a restart):

```yaml
server:
  trusted-proxies: [127.0.0.1]
management:
  allow-remote: true
  admin-page: remote
```

The gateway then takes the client's address from the proxy. Without it all clients of the
proxy count as one, so five wrong keys from one of them lock the page for all of them. The proxy also has to send
`X-Forwarded-Proto: https`, or the session cookie goes without `Secure`. With several values the first
one counts.

## Other websites

Every route that takes the management key, and those of the [computers](admin-people.md#computers), answer only pages the gateway serves itself:
`/v0/management`, `/v8/management`, `/v8/device`, `/mcp`, `/admin/api` and `/keep-alive`. A request from another
origin, another port of this machine included, is refused with `other_site` before its key is looked
at. So a website you visit can't try keys on your gateway, and can't lock you out with wrong ones.

- A web panel served from another origin stops working, and no setting brings it back. Use this
  page. The control panel at `/management.html` is gone since 0.11.
- Clients that are not browsers (`ay`, `curl`, MCP clients) work as before, and so do the model
  routes for every website.
- Browsers tell where a request comes from only over https and on `localhost`. Elsewhere the gateway
  compares `Origin` with `Host`, so a proxy in front over plain http has to pass `Host` on.

## Nothing else on this address runs script

The session of this page can be used by any document the browser loads from the same address, so the gateway serves no
other page that runs script. Every answer outside `/admin` has `X-Content-Type-Options: nosniff`, and every one a
browser could open as a page also has `Content-Security-Policy: sandbox; default-src 'none'`: the browser shows it
without script and as if it came from another site. That is every answer but those with one of a few types that are
never a page: JSON, a stream of events, `application/octet-stream`, pictures (not SVG), sound, video and fonts. An
answer that names two types, or none with a body, gets the policy as well. That holds for the page after a sign-in at
a provider, for what a plugin serves below `/v0/resource/plugins/` and for files a provider sends through. So a page of
a plugin can show text and links, and no more.

## Names of the gateway

A page on another website can give its own name the address of your gateway after it was loaded (DNS rebinding). The
browser then treats the gateway as that page's own site, and the check above sees nothing wrong. So the same routes,
and the page itself, answer only under a name the gateway knows to be its own. Anything else gets 421 `unknown_host`
before a key is looked at or counted, with the name of the line to add.

| Answers under | |
|---|---|
| an IP address | of this machine, the network or a VPN, with any port. A page can't point an address somewhere else |
| `localhost` | and names that end in `.localhost` |
| the machine's name | what `hostname` prints, its first part, and that with `.local` |
| `server.host` | when it is a name |
| the names of the certificate | with `server.tls` |
| `management.people.address` and `local-address` | |
| `management.hosts` | a list for every other name: `hosts: ["gateway.lan", "box.tail1234.ts.net"]`. It applies without a restart |

A request that a proxy on another machine in `server.trusted-proxies` passes on is not checked: that proxy decides
which names it serves. A proxy on the gateway's own machine (`127.0.0.1` or `::1` in that list) is checked like a
direct caller, because every page and program on that machine has its address: both `Host` and the first name in
`X-Forwarded-Host`, when it sends one, have to be names from the table. With such a proxy the Redis protocol on the
same port no longer takes a connection from this machine for a local one: it needs `allow-remote: true` and the
management key.
A proxy or tunnel that is not trusted and passes its own name on as `Host` needs that name in `management.hosts`.
The model routes (`/v1/...`) answer under every name, and so does the address a provider sends the browser back to
after a login.

`ay`, `ay-bar`, `curl` and MCP clients follow the same rule: by `127.0.0.1`, `localhost` or an IP address nothing
changes, by a name that is not on the list they get the 421 with the line to add.

## Sessions

- The sign-in runs the same check as the management API, with the same limit: 5 wrong keys stop
  admin access from that address for 30 minutes, on the page and on the API. Requests without a key
  are refused but not counted. Wrong keys that a proxy on this machine passes on without being in
  `server.trusted-proxies` count together, apart from those typed on this machine.
- A session ends after 30 minutes without use, after 12 hours, at sign-out, when the management key
  changes and when the gateway restarts. The gateway holds the key in memory for that time; the
  browser never stores it.
- The session cookie is `HttpOnly`, `SameSite=Strict`, limited to `/admin`, and `Secure` over https.
  Browsers send cookies to every port of a host, so each request also needs a token that only this
  page's origin can read.
- What can't be undone or hands control over asks for the management key again, or for the
  [password of a person](admin-people.md#confirming): revoking or replacing a
  key, removing an account or a provider key, adding a provider key, signing in to an account, the
  proxy of an account, pausing all keys, naming the gateway's own key, plugins, going back to earlier settings, and
  everything about people and roles. Removing something also asks for its name.
- Other changes, such as making a consumer or changing its accounts, only need the session. Set
  `management.confirm-changes: always` to be asked at every change except switching an account on,
  clearing a cooldown and a test request. It applies without a restart.
- The page reaches a fixed list of management routes. Its changes are in the
  [audit trail](management-api-v8.md#audit-trail) with the front `web`.

## Keys made elsewhere

- **Named keys made by `ay` or by hand** can be changed, replaced and revoked too. The dialog says
  what stops working, and the name has to be typed next to the management key. Only then does the
  page send `force`. Changing the accounts of such a key replaces its patterns (`claude-*`) with
  exactly the accounts that are ticked.
- **Keys without a name** reach every account of their group. Give one a name: the key stays the same
  and works on, with only the accounts you tick. Revoking one asks for its fingerprint. If the list of
  keys changed in between, nothing is saved and the page reads it again.
- **The gateway's own key**, the first one in `access.api-keys`, can get a name after a warning and its
  fingerprint: `ay` and other local tools use it. Once it has a name, an owner or the management key can renew
  it, with its name typed and with an overlap of at least a minute, so that no program stops at once. Programs that read the key
  from the config have the new one at once, all others need it before the old one ends. It can't be revoked or limited here.
  Keys of a scope are only shown.
- **A name for a key without one**: from the Overview, the list of keys or its page. It is a
  [note](management-api-v8.md#consumers), so the key reaches what it did before and its usage goes on. Every page shows it
  with the end of the key behind. *Choose its accounts* is what limits such a key.

Usage is kept for 400 days, also after a revoke. A new consumer with an earlier name starts at zero, and
the earlier one shows in Activity as `bot, revoked (1)`.

## Provider keys

A key goes in and never comes out: the page gets the first 8 digits of its SHA-256. The management API
can only replace the whole key list of a provider, which loses the comments in it. So the gateway reads
its config, changes the one entry and writes it back in one step, which is refused when the config
changed in between. Comments and order stay; blank lines between entries can go. Before it saves:

- **Add** shows who can use the key at once: keys without a limit in the same group, and consumers whose
  pattern matches, or everybody, see [When nothing is limited](#when-nothing-is-limited). If that is not
  what happens at the moment of saving, nothing is saved.
- **Replace** gives the account a new id. Pins of `account-scope` that name the old id get the new one in
  the same write, and the gateway checks that exactly the same consumers reach it. A scope keeps the old
  id next to the new one: the old account is still there for a moment when the new scopes apply, and
  outside its scope every key without a limit would reach it. The old id is marked with a comment,
  `# replaced, goes with the next one`, and the next replace in that scope takes it out if no account and
  no key has it any more. Ids without that comment are never taken out. When the `account-scope` settings
  would outgrow what the plugin accepts, nothing is saved.
- **Before it saves a new key** the gateway asks the service for its list of models, which costs nothing.
  A key the service refuses is not saved. When the service doesn't answer or has no list, it takes
  `save_anyway`. Addresses on your own network are fine; link-local and cloud metadata addresses are not
  asked and not saved (409 `address_not_allowed`, also with `save_anyway` and for Vertex, which has no list to ask
  for), and the key never follows a redirect to another host. This holds for the check and for the save: the
  address of a saved account is not looked at again each time the gateway connects to it, so a name that led to
  an allowed address when it was saved is trusted afterwards (a check at every connection is planned for a later
  release). The gateway's own port on this machine is not
  asked and not saved as an address or proxy either: a provider key sent there would be a wrong admin key, and five of
  them stop the admin key for 30 minutes. Every such check has the header `X-Ay-Model-Check`, and the admin routes
  refuse what has it (403 `own_check`) before a key is counted, in case a relay leads back here. The limit is per person
  (for the management key per session): 20 calls a minute to an address someone chose, then 429 `too_many_checks` with
  `Retry-After`. Checking a key, saving a new or replaced one, asking an account for its models, testing an account,
  starting the sign-in to an account and a change to an address or proxy with a host in it count together, so a check and the save after it are two. It is one count
  for the person: a second browser gives no more, and a request that is refused because it is for owners is not counted. The answer of a check has the reason and the names of the models, never a
  text of the service.
- **Change** can also set the name, address, proxy, priority and weight. The first three give the account's keys
  new ids; pins, the lists of the keys, templates, the note and the usage follow.
- **Switch off** excludes every model (`"*"` in the key's `excluded-models`); an `openai-compatibility`
  entry has one switch, `disabled`, for all its keys.
- **Remove** takes the entry too when it was its last key. Switch and remove without `key` and
  `fingerprint` are for all keys of the account at once.

YAML anchors anywhere in the config are written out in full by the first change.

The file of a video is at an address the provider names (`GET /v1/videos/{id}/content`), and the gateway fetches it
for the caller. Link-local and cloud metadata addresses and the gateway's own port are never asked, in a redirect
either. An address on this machine or on a private network is only asked when the account's own address
(`base-url`) is on this machine or on a private network too; a provider out on the internet has no reason to name
one. The address is checked before the request and again when the connection is made, so a name that leads
elsewhere a moment later is refused as well. With a proxy (`proxy-url`, or the proxy of the environment) the proxy
looks the name up and decides. The caller gets 502 without the address.

## When nothing is limited

Groups and ticked accounts only hold while the `account-scope` plugin runs. When it doesn't, every screen
that shows who reaches an account says what is true at that moment:

| | |
|---|---|
| off, missing or not running | every key reaches every account |
| the same, but in `plugins.require` | nobody reaches anything: a running gateway answers 503, and a stopped one doesn't start |
| running, but it refuses its config | nobody reaches anything: every request fails with `account_scope_unplaceable`. Undo the last change under `plugins.configs.account-scope`; the gateway's log says what it refuses |
| no client key in `access.api-keys` | the gateway asks for none: anyone reaches the default group, or every account when `account-scope` doesn't run |
| the same, but a plugin checks clients | only the clients that plugin lets in |

The config file counts as well as the running gateway: what is switched off in the file counts as off,
also in the moment before the gateway has read it.

## What an open page shows

What the gateway knows is on a visible page within a second: accounts, limits, keys, numbers, logs, history and
settings. The page keeps one stream open, `GET /admin/api/events`. The gateway looks for changes four times a second and
sends the marks of the parts that changed, or a line of two bytes each second when nothing did:

```
event: changes
data: {"limits": "k3v9x21mz", "usage": "k3v9x2a07"}
```

A mark only says that the part is another one than before. The page then reads what it shows of that part, at most
every 0.7 seconds, with the routes it has for it. So rights and hidden names stay with the routes, and a page that was
away compares marks instead of catching up. The parts are `accounts`, `limits`, `seen` (the age of the limits),
`config`, `usage`, `people`, `history`, `logs`, `messages`, `models` and `prices`, each only for who may read a route
that has it, and `me`.

- Without the stream for 3.5 seconds the page asks `GET /admin/api/changes` for the same marks once a second, and says so.
- A hidden tab has no stream and asks for nothing. It catches up when it is looked at.
- 200 pages can be open, 20 of one person.
- Limits come from the providers and are as old as their last answer. The page shows that age. It counts in the browser.
- Every answer to a request brings the limits of its account. The gateway looks up a Claude or Codex sign-in that
  answers nothing every 15 minutes, and every 60 to 75 seconds while a page is open, one question at a time per provider
  and the same few for any number of pages. After an error it waits twice as long each time, up to an hour, after
  a 429 at least 5 minutes or as long as the provider says. It never looks up an account of a scope other than the default
  one of `account-scope`: those are kept apart for somebody else.
- What a page reads successfully is not in the access log, or the log on the page would grow because somebody reads it.
  Changes and refusals are.

## Logs

The log needs `observability.logs.logging-to-file`, the failed requests `error-request-logs`. Those files
hold whole prompts. The list shows time, status, route, model, error, account and consumer; the request
itself opens on a click. Client keys, provider keys, tokens and passwords are blanked by what they look
like, so something private in the text of a prompt still shows. In an address every value of the query is
blanked, whatever its name. The values of the `headers` a provider
group or key has in the config are blanked wherever they stand, and of the headers the gateway sent to the
provider only plain ones like `Content-Type`, `Accept`, `User-Agent` and `Anthropic-Version` keep their value. The consumer comes from the shortened key in the
file and is left out when two keys look the same. A request of more than 16 MB is listed, but doesn't
open here. With `request-log`, which keeps every request, the failed ones have no files of their own and don't open either.

Opening a request is a line in the history. The gateway's own messages come from the last 20,000 lines of its log. They are
blanked before they are searched, so a search can't find a key.

## Removing an account

This deletes its login file, without a copy. Signing in again is the only way back. Pins that name the
file stay in the config, so the same account has its consumers back after a new sign-in.

## Signing in again

An account that needs a sign-in has a button for it. The page opens the provider in a new tab. Copilot,
xAI and Meta show a page or a code and the back office notices when you are done; Claude, Codex, Gemini
(Antigravity) and Devin end on a `localhost` address, which you paste into the page. That works from any
machine, and the gateway opens no port for it.

The new sign-in goes into the same credential file, so its id, pins, aliases and settings stay. The
gateway refuses a sign-in of another account and keeps the old one. For a Claude login saved without its
organization it can only compare the account, so pick the same organization.

Not from here: Kimi, which doesn't say who signed in, and Copilot on a company's GitHub. Add those as
new accounts.

## Signing in to a new account

`POST /admin/api/accounts/sign-in` with a `provider` (`claude`, `codex`, `copilot` or `kimi`) and without
a name starts it. `host` is for Copilot on a company's own GitHub, `acme.ghe.com`.

A new account starts switched off. Keys without a list of accounts reach their whole group, and a list
with a pattern such as `claude-*` matches new files too, so they would have it before anybody looked. The
answer says who will reach the account. Give it its group, then switch it on. An account that was there
already is only renewed, and stays as it was.

Next to the account the page makes a key of its own for it, unless you take the tick out. You are its user: a computer
you connected gets the key and the command `ay-<key name>` by itself, see [who uses a key](admin-people.md#who-uses-a-key).
`ay login` does the same from a terminal, and writes the profile, the key and the command on that machine right away.

## The group of an account

An account can move to another group of `account-scope` while no client key or template names it: a
key can use its own group and the default one, so it would lose an account that moves away. The check
lists the keys that would gain or lose it. Not from here: groups that a pattern in the config fills, and
the last account of a group.

## Working on it

The page is in `web/`: React and TypeScript, built with Vite and Bun. The build goes to `internal/adminpage/web2`
and is committed, so `go build` needs no Bun. [web/README.md](../web/README.md) has the commands and where things
are. The page runs under a Content-Security-Policy without inline script or style and with Trusted Types, so text
from the API reaches the document as text only.
