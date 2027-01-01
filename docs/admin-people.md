# People, roles and passwords

The [back office](admin-page.md) opens with the management key. It can also know people: each signs in
with a name and a password, has a role, and shows up by name in the history. With people set up it can
open on a phone and other devices too.

Nothing changes on a gateway that has no people and no `management.people.address`. The management key
keeps all rights, for the page as for `ay`, `curl` and MCP clients.

The back office has the screens for this: people and roles are on the Access page, and your own password is in the
Settings. This page also describes the API under `/admin/api` that they use. Coming from
0.8 to 0.10, where people had passkeys? See [Updating from passkeys](#updating-from-passkeys).

## Setting it up

1. On the machine the gateway runs on, open `http://localhost:8317/admin`. From another computer a tunnel
   does it: `ssh -L 8317:localhost:8317 gateway.acme.test`.
2. Sign in with the management key and make the first person, with a name and a password. They are an owner.
3. For other devices, give the gateway its https name:

   ```yaml
   server:
     trusted-proxies: [127.0.0.1]   # only with a proxy, needs a restart
   management:
     admin-page: remote
     people:
       address: "https://gateway.acme.test"
   ```

4. Sign in there with the same name and password. Others get a link and choose their own password.

| Setting | |
|---|---|
| `management.people.address` | the https address other devices use, with a port if it isn't 443. No path, no IP address |
| `management.people.local-address` | the address on this machine if it isn't `localhost` with `server.port`, like `http://localhost:9000` for a tunnel. The name has to be `localhost` |

One-time links are made for these two addresses, never for one that a request names.

## When it opens on other devices

All of this has to be true. Otherwise every request from elsewhere gets 403 with one of these codes:

| | |
|---|---|
| `not_allowed` | `management.admin-page` isn't `remote` |
| `no_address` | `management.people.address` is missing or isn't an https name |
| `no_https` | the request didn't come over the gateway's own TLS, and no proxy in `server.trusted-proxies` says `X-Forwarded-Proto: https`. What anyone else writes there doesn't count |
| `people_damaged` | the file with the people can't be read |
| `no_owner` | no owner has a password |

`other_devices.missing` in `GET /people` lists what is still to do.

Before these, a request under a name the gateway does not know as its own gets 421 `unknown_host`, on this machine
too: see [names of the gateway](admin-page.md#names-of-the-gateway). The name in `management.people.address` is known.

`management.allow-remote` isn't needed. It is about the management key: while it is off, that key is
refused from elsewhere, on the page too. As soon as a gateway has people or an address for them, `allow-remote` and
`admin-page: remote` no longer open the page over plain http.

## Passwords

- 12 to 256 characters. Any will do, nothing has to be mixed in.
- The file has an argon2id hash with its own random salt and the parameters it was made with (32 MiB, 2 rounds,
  1 thread). When a later version uses others, old hashes work on.
- At most two passwords are hashed at a time, so sign-ins can't use up the memory. A request that waits for 10
  seconds gets 503 `busy`.
- A name that isn't there, someone who is switched off and someone without a password get the same answer as a wrong
  password, after the same work.
- Names are compared without upper and lower case.

After 5 wrong passwords an address (for IPv6 a /64) waits for 30 minutes and gets 429 `locked`, the right password
included. Everyone else goes on, so nobody can lock an owner out from somewhere else.

- Signing in, confirming and the current password in `/me/password` count together. A right password takes no wrong
  one back.
- The address is the client's when it comes through a proxy in `server.trusted-proxies`, and the proxy's when it
  doesn't. What a client writes into `X-Forwarded-For` itself makes no difference.
- Wrong management keys count apart, with the same numbers. So the key still works on the gateway's machine after
  wrong passwords there. That answer is a 403 `locked`.
- Both say how long in `retry_after` (seconds) and `Retry-After`. A restart of the gateway starts the count over.

## Sessions

- `POST /session` (management key), `/sign-in`, `/join/finish` and `/people/first` answer with a `token` and a
  cookie. Every request needs both: the cookie, and the token in `X-Ay-Admin-Token`. That header is what another
  website can't send for you. Such a request is refused with `other_site` before that.
- A tab keeps its token for as long as its session lasts, and every sign-in gives a new one. 401 `signed_out` means
  the session is over. The page keeps the token in the tab it signed in with and hands it to no other tab: a new
  tab signs in again, with the user name filled in.
- A browser has one session at a time, and its tabs share it. A sign-in that comes with the cookie of a live
  session of the same person, or with the management key for a session of that key, adds a token to that session:
  the answer has the same cookie and a token for the new tab, and the first tab goes on. Such a token has nothing
  of its own. It ends when the session does, by time, sign-out, a new password elsewhere or the person going, and
  it has the rights the person has at each request. A session has at most 8 tokens, and the oldest goes first. A
  sign-in of somebody else, or with a cookie whose session is over, begins a new session and ends the one the
  browser had, in all its tabs. A sign-out ends the session for every tab, and the page tells the other tabs.
- A person's session ends after 7 days without use and after 30 days in any case. It outlives a restart of
  the gateway. One with the management key ends after 30 minutes, 12 hours, or at a restart.
- The file has only the SHA-256 of cookie and tokens. It keeps at most 20 sessions a person; the one unused for
  longest goes first. The tokens of later tabs are in `more_tokens_sha256` of a session. A file without it is read
  as it is, and a version that does not know it keeps the first tab of each session signed in.
- Switching a person off or removing them ends their sessions at once. So does a new password: with `/me/password`
  all but the one it was changed in, with every tab of that one, through a link all of them.
- Requests that are already open are included. The gateway reads the whole request before it looks at rights, and
  looks the person up again right before it writes. Someone who lost a right by then gets 403 `no_right`, someone
  who was signed out 401 `signed_out`, and nothing changes.
- An account sign-in that a person began is saved only if they are still signed in and may still add accounts when it
  ends.
- A request has to arrive within 15 seconds. After that it gets 408 `body_missing`, and a confirmation made for it
  can still be used.
- A new password or ending someone's sessions also takes back the person's open links for a new password. So does
  another role, other accounts, and other rights in the role they have.

A sign-in answers:

```json
{"token": "...", "version": "0.11.0", "idle_minutes": 10080,
 "person": {"id": "5f0c...", "name": "Ada", "role": "owner", "role_name": "Owner", "owner": true,
            "rights": {"usage": ["see"], "keys": ["see", "change", "remove"]},
            "accounts": null, "session": "91ab..."}}
```

`GET /session` returns the same `person`, so a page can hide what this person can't do. That is for looks:
the gateway checks each request. Without `person` it is a session of the management key.

## Confirming

What can't be undone or hands control over asks for the password again, or for the management key from someone who
signed in with that. Such a request answers 403 before it changes anything:

```json
{"error": "confirm_needed", "message": "Enter your password to confirm this.",
 "action": "POST /consumers/bot/revoke", "with": "password"}
```

`with` is `password` or `admin_key`. Send that with the `action`, then repeat the request within 2 minutes:

```http
POST /admin/api/confirm
Content-Type: application/json

{"action": "POST /consumers/bot/revoke", "password": "..."}
```

```json
{"status": "ok", "action": "POST /consumers/bot/revoke", "seconds": 120}
```

One confirmation is good for one request to exactly this action, in this session. A session of the management key can
also send `"admin_key"` with the request itself. The key doesn't stand in for the password of a person.

| Asks each time | Asks only with `management.confirm-changes: always` |
|---|---|
| inviting, links, removing people, their role, switching them off or on, ending their sessions, taking a computer of theirs away | the name of a person |
| connecting a computer of one's own | |
| adding somebody who uses a client key | taking somebody off a client key, making a key with users |
| what a role may do | |
| signing in to an account, its `proxy`, its group, removing it | its other settings, switching it off |
| adding, replacing and removing a provider key, a new address or proxy for one | switching one off or on, its ranks, models, note, name, priority and weight |
| renewing and revoking a client key, naming the gateway's own | making a client key, its name, accounts, order, rules and template, taking a change of them back, ending an overlap |
| pausing all client keys | letting them work again, starting the access rules |
| removing a key template | making and changing one |
| plugins, going back to an earlier config, putting a broken one right | settings |
| opening the gateway to other devices, a new admin key, the settings of Ask AI | closing it |

Reading, signing in and out, ending one's own sessions, taking a computer of one's own away, switching an account on, clearing a cooldown, a test request,
asking an account for its models, what a move to another group would change, and the note and the usage access of a key
never ask. `/me/password` has the current password in it.

### A new address or proxy

A bought key goes to its account's address through its proxy, with the account's headers. Whoever sets a new address or
proxy gets the stored keys with the next request, so the right to change accounts is not enough for that.

- `POST /providers/change` with `base_url` or `proxy`. The rule: a person sends to a new place only what they have
  already. So someone who is no owner can do it for an account with exactly one key and no headers, and sends that key
  as `current_key`. An account with several keys, or with headers on the account or on a key, is for owners: 403
  `owner_only`, whatever key comes with the request. One key says nothing about the others, and it can be one the
  person added or put in the place of another a moment ago. This holds in every order of adding, replacing and
  removing keys: what was stored before a person's own key never goes to an address that person chose.
- An owner sends one key the account has now as `current_key`, any of them. The gateway compares it with the stored
  ones and never shows them. Without it the answer is 403 `key_needed`, with another one 403 `key_mismatch`, both with
  the `fingerprints` of the keys that would do. The same two answers go to a person at an account with one key.
- `POST /accounts/settings` with `proxy`: a login has no key to ask for, so its proxy is for owners, 403 `owner_only`.

The admin key and the management API are not asked: that key reads the config file anyway. Going back to an earlier
config brings back the addresses of then, which someone had set before, and takes the rights for settings, accounts and
routing together. Replacing a key and adding one to an account send only the new key to the address the account has.

### The key of Ask AI

The client key [Ask AI](ask-ai.md) answers with, and the key or template it follows, change for owners and the admin key
only: 409 `ask_key_owner_only` for everybody else, whatever their role may do with keys. Its note is no exception.

The same holds for every account that key reaches, the ones of the key it follows or the ones its lists name: whatever answers
there reads everybody's questions. For everybody but owners and the admin key these answer 409 `ask_key_owner_only` on
such an account: `POST /providers` into it, `/providers/replace`, `/providers/change` with any field, `/providers/status`,
`/providers/remove`, `/accounts/scope`, `/accounts/status`, `/accounts/remove` and `/accounts/settings`. An account the
key names that is not there counts too, so nobody makes it anew. `GET /accounts` marks these rows with `"ask_ai": true`.
Signing in again to such an account (`POST /accounts/sign-in` with its `name`) answers the same, because a new login
decides who answers there. The sign-in of a new account (`provider`) that turns out to be for such an account saves
nothing: its status ends with `"status": "error"` and a text that says only an owner can sign in to it again. Going back to an [earlier config](management-api-v8.md) that changes such an account answers
403 `owner_only` with `paths`, and taking back a change of the key or of the one it follows (`POST /consumers/<name>/undo`)
answers 409 `ask_key_owner_only`.
Asking an account for its models, testing it, ending its cooldown and the sign-in of an account the gateway does not
have change nothing of it and stay with the role. A new account starts switched off, and switching one on that the key names is for owners.

## Routes

Everything is below `/admin/api`. Errors are `{"error": "<code>", "message": "<text to show>"}`.

Without a session:

| Route | |
|---|---|
| `GET /entry` | `people`, `damaged`, `places`, `system`: what the gateway runs on, only for its own computer, `admin_key`: whether the key is taken from here, and `without_password`: whether someone still needs a link after the update from passkeys |
| `POST /session` | `{"key"}`: sign in with the management key |
| `POST /sign-in` | `{"name", "password"}`. A wrong one is 403 `wrong_password` |
| `POST /join` | `{"link"}`: what a link is for. `kind` is `invite` or `password`, with `name`, `role_name`, `expires`. Doesn't use it up |
| `POST /join/finish` | `{"link", "password"}`: the password they choose. Answers like a sign-in |

For everyone about themselves. With the management key all but the first answer 409 `no_person`:

| Route | |
|---|---|
| `POST /confirm` | `{"action", "password"}` or `{"action", "admin_key"}`, see [Confirming](#confirming) |
| `GET /me` | oneself, with sessions |
| `POST /me/password` | `{"current", "password"}`. Signs out all other devices |
| `POST /me/sessions/<id>/end`, `POST /me/sessions/end` | sign out one device, or all others. Never asks |
| `GET /me/devices` | one's own [computers](#computers) |
| `GET /me/devices/code/<code>` | the computer that shows this code: `name`, `address`, `expires`. 410 `code_over` when there is none |
| `POST /me/devices` | `{"code"}`: connects it for oneself. Asks each time |
| `POST /me/devices/<id>/end` | takes one away. Never asks |

For people with the rights for `people`, and the management key. All but the lists and a new name ask each time:

| Route | |
|---|---|
| `GET /people` | people, each with their [computers](#computers) in `devices`, open links, `other_devices` |
| `GET /people/<id>` | one person, with `devices` and `client_keys` |
| `POST /people/first` | the first owner, management key only: `{"name", "password"}`. Answers like a sign-in |
| `POST /invites` | `{"name", "role", "accounts", "hours", "origin"}`. With `accounts`, the list the person is limited to, also `accounts` see: 403 `no_right` |
| `POST /invites/<id>/cancel` | take a link back |
| `PATCH /people/<id>` | any of `name`, `off`, and `role` with `accounts`. With `accounts` also `accounts` see: 403 `no_right`. Another role or other accounts for someone who may do as much as the one who asks: 403 `equal_rights`, for all but owners |
| `POST /people/<id>/remove` | `{"confirm_name"}`. Answers with `client_keys` |
| `POST /people/<id>/link` | `{"hours", "origin"}`: a link for a new password. For oneself only an owner and the admin key make one, good for 15 minutes at most: 403 `owner_only` for everybody else, who change their password with the old one (`POST /me/password`). For someone who may do as much as the one who asks, only an owner makes it: 403 `equal_rights` |
| `POST /people/<id>/sessions/end`, `.../sessions/<id>/end` | sign them out |
| `POST /people/<id>/devices/<id>/end` | take a computer of theirs away |
| `GET /roles`, `POST /roles`, `PUT /roles/<id>`, `POST /roles/<id>/remove` | `{"name", "rights"}`. `PUT` on one's own role, or on the role of someone who may do as much: 403 `equal_role`, for all but owners |
| `POST /people/start-over` | put a damaged file aside, see below |

For keys, logs and settings, besides what the page uses already. The right is what a person needs. Which of
them ask is in [Confirming](#confirming):

A request that names accounts takes the right to see them: whenever the body of one of these routes has `accounts`,
a role without `accounts` see gets 403 `no_right` and nothing changes, whether the accounts exist or not. Such a
person gives a key its accounts through a template somebody else made, or lets it follow another key. People who are limited to some
accounts are the exception: they name accounts within their own as before, see [below](#roles). The same holds for
`POST /invites` and `PATCH /people/<id>` above, where `accounts` is the list a person is limited to: without
`accounts` see, somebody with the rights for `people` invites and changes people only without such a list
(`"accounts": null`), and the page shows the reason in place of the accounts to pick.

An answer names accounts only to who sees them. Without `accounts` see and `names`, an account in an answer of the routes below
has `"id": ""` and no name, label or provider, so a list says how many accounts there are and not which. That holds
for the answer of a change and of an undo too, and for what [Ask AI](ask-ai.md) reads for such a person, since its
tools use these routes. People limited to accounts read the names of their own, and get nothing else anyway. The page
then shows `2 accounts` where it has names for others.

| Answer | Without `accounts` see and `names` |
|---|---|
| `GET /consumers` | each key has `"accounts": [{"id": "", "disabled": false}]`, `""` for each entry of `credential_globs`, `shared_globs` and `undo.accounts`, and `"answers": {"accounts": [{"id": "", "share": 80}]}`: how many and their shares. `same_as` and `followed_by` name keys and stay. `accounts`, the ones a key can be given, is `[]` and `key_names` is `{}` |
| `consumer` in the answer of `POST /consumers` and of every change of a key: its accounts, order, template, rules, note, a new key, the end of an overlap, an undo, a name for a key without one | the same as in the list |
| `GET /key-templates`, `template` in the answer of a change | `"accounts": [{"id": "", "present": true}]` |
| `GET /consumers/<name>/answers`, `GET /routing/answers` | `""` for each id in `answers` and `next_answers`. `accounts` has the accounts of the key with `"id": ""`, `disabled`, `answers`, `reachable` and `reasons`. Accounts the key does not reach (`"reachable": false`) are left out, so the list does not say how many accounts the gateway has. With `account=` the answer is 403 `no_right` |
| `GET /people`, `GET /people/<id>` | `accounts` of someone limited to accounts, and of an invite, has `""` for each. `GET /me` and the session keep one's own list |
| `GET /usage/stats` | a line of `groups` by account has `""` for `account`, `account_ref` and `account_name` and no `upstream_host`. `provider` and the numbers stay. With `account=` the answer is 403 `no_right` |
| `GET /usage/limits`, `GET /usage/forecast` | `""` for `account` and `account_name` of each line. With `account=` 403 `no_right` |
| `GET /usage/live` | the same for each of `accounts`. With `requests=1` an entry has the `provider` and no account. With `set=` 403 `no_right`. The stream ends with `no_right` when the person gets or loses `accounts` see or `names`, and the page opens it again |
| `GET /limits/claude`, `GET /limits/copilot` | `""` for `name`, `email` and `auth_index` of each login, and for the name of a Console account and the `name` and `uuid` of its organizations |
| `GET /tries`, `GET /logs/requests` | `""` for `account` of each of `tries`, so a request says how many accounts it tried and what each answered. With `account=` 403 `no_right` |
| `GET /logs` | no `account` in `failed`. In `entries`, and in `route` and `error` of `failed`, `(an account)` stands where the text has the id, name, email or label of an account of the gateway |
| `GET /logs/messages`, `GET /logs/failed`, `GET /logs/requests/text` | `(an account)` in the texts, the same way. `q` searches what is left, so the name of an account finds nothing |
| `GET /audit` | `"target": ""` for a line of a route that acts on an account: all but those below `access`, `config`, `config-file`, `config-versions`, `consumers`, `gateway`, `key-templates`, `observability`, `plugins`, `server` and `unnamed-keys`, and the lines of the page about people. `(an account)` in `target` and `detail` of the others |

A name is taken out of a text as a whole word of 4 characters or more, so an account called `work` leaves `network`
as it is. What a provider wrote about an account in other words stays: the text of a request is for `texts` see.

`accounts` `names` is a right for the names alone, and the viewer has it. It gives back which account a line of the
usage, the limits, the tries, the logs and the history is about, for a role that has the right to read that line.
It opens no route: `GET /accounts`, `/accounts/models`, `/accounts/settings`, `/providers` and `/models` stay 403
`no_right`, `GET /gateway` has no `accounts`, and a request that names accounts in its body still takes `accounts`
see. `see` has `names` in it.

| Answer | With `accounts` `names`, without see |
|---|---|
| `GET /consumers`, `GET /key-templates`, `GET /consumers/<name>/answers`, `GET /routing/answers`, `GET /people`, and the answers of their changes | as without the right: how many accounts, not which. `account=` of who would answer stays 403 `no_right` |
| `GET /usage/stats`, `GET /usage/limits`, `GET /usage/forecast`, `GET /usage/live` | `account`, `account_ref` and `account_name` as for who sees accounts. The name is the label of the account, which can be an email. No `upstream_host`. `account=` and `set=` work: they narrow what the person reads anyway |
| `GET /limits/claude`, `GET /limits/copilot` | `name` and `auth_index` of each login, and the name of a Console account. `""` for `email`, and for the `name` and `uuid` of the organizations of a Console account |
| `GET /tries`, `GET /logs/requests` | `account` of each of `tries`. `account=` works |
| `GET /logs`, `GET /logs/messages`, `GET /logs/failed`, `GET /logs/requests/text` | the texts as they are, with `account` in `failed`, and `q` finds a name. An email stays in a text: it is the id or the label of most logins |
| `GET /audit` | `target` and `detail` as they are |

Not changed, since they name no account: `GET /consumers/<name>/setup`, `GET /gateway`, `GET /roles`, `GET /settings`,
`GET /session`, `GET /usage`, `GET /usage/apps`, `GET /usage/prices`, `GET /config-versions` and `GET /config-file`
(paths of the config and counts, `follows` names the kind of account and never its key).

| Route | Right | |
|---|---|---|
| `GET /consumers/<name>/answers?model=&account=` | `keys` see | [who would answer](management-api-v8.md#who-answers) a request of this key. `account=` takes `accounts` see |
| `POST /consumers/<name>/undo` | `keys` change | [takes back](management-api-v8.md#taking-a-change-of-accounts-back) the last change of who answers, for the keys that follow it too, for 7 days |
| `GET /consumers/<name>/setup?app=` | `keys` see | [what an app needs](management-api-v8.md#setup-of-an-app) |
| `GET /accounts` | `accounts` see | `accounts` has [plans and bought keys](management-api-v8.md#accounts), `used_by` only with `keys` see. `list` is the same for older clients. While the config file can't be read, only the plans are there, and `list` is `null` with the code in `list_error`. `?logins=1` answers with the plans in the older form |
| `POST /accounts/models/refresh` | `accounts` change | asks one account for its models again |
| `POST /accounts/scope/check`, `POST /accounts/scope` | `accounts` change | [the group of an account](admin-page.md#the-group-of-an-account): what a move changes, and the move. The move asks each time |
| `POST /providers/change` | `accounts` change | [ranks, models and note](management-api-v8.md#accounts) of a bought key, and `base_url`, `proxy`, `priority`, `weight`, `new_name`. Asks each time with `base_url` or `proxy`, and a person sends a key the account has now as `current_key` with them, see [a new address or proxy](#a-new-address-or-proxy) |
| `GET /key-templates` | `keys` see | the [key templates](management-api-v8.md#key-templates) |
| `POST /key-templates`, `PATCH /key-templates/<name>` | `keys` change, with `accounts` also `accounts` see | `{"name", "accounts", "models", "tokens_per_day", "tokens_per_month", "requests_per_minute"}`. `PATCH` takes no `name`, and `replace_edits` when asked for |
| `POST /key-templates/<name>/remove` | `keys` remove | `{"detach"}`. Asks each time |
| `PUT /consumers/<name>/template` | `keys` change | `{"template"}`. For a key made elsewhere also `confirm_name` |
| `POST /consumers/<name>/template/remove` | `keys` change | the key keeps its values |
| `POST /consumers` | `keys` change, with `accounts` also `accounts` see | takes `same_as` or `template` in place of `accounts`, and `order` and `next_models` with them |
| `PUT /consumers/<name>/accounts`, `POST /keys/<fingerprint>/name` | `keys` change, with `accounts` also `accounts` see | `accounts`, `order`, `next_models` or `same_as`, see [who answers a key](management-api-v8.md#accounts-order-and-shares) |
| `PATCH /consumers/<name>/users` | `keys` change, for others than oneself also `people` see | `{"add": ["<id>", "me"], "remove": ["<id>"]}`, see [who uses a key](#who-uses-a-key). Asks each time when it adds somebody |
| `PATCH /consumers/<name>/rules` | `keys` change | the [rules](management-api-v8.md#rules) of a key. For a key made elsewhere also `confirm_name` |
| `GET /ask`, `POST /ask` and below | `ask` use, the settings owners only. Without it `GET /ask` says only `{"may_ask": false}` | [Ask AI](ask-ai.md). Each of its tools is checked by the route it calls |
| `GET /tries` | `logs` see | the [accounts tried](management-api-v8.md#tries) for failed requests, and refusals. `consumer`, `account`, `result`, `request_id`, `limit`. `account` takes `accounts` names |
| `POST /consumers`, `PUT /consumers/<name>/note` | `keys` change | `note`, or `{"note"}`. The second never asks. The first also takes the [rules](management-api-v8.md#rules) and [`users`](#who-uses-a-key), and makes no key when one is wrong |
| `PUT /keys/<fingerprint>/note` | `keys` change | `{"index", "note"}`. What a key without a name is called on the pages. It never asks and changes nothing the key reaches |
| `POST /consumers/<name>/key` | `keys` change | takes `overlap_minutes`. For the gateway's own key: owners only (`owner_only`), with `confirm_name` and an overlap (`overlap_needed`). Asks each time |
| `POST /consumers/<name>/overlap/end` | `keys` change | the old key stops now |
| `PUT /consumers/<name>/usage-access` | owners and the admin key | `{"access": "own"}` or `all`. Never asks. Everyone else gets 403 `no_right`. While a key has `all`, a new key for it, the end of its overlap, a key under its name again and a name for it are for owners and the admin key too: 409 `sees_all_usage`. Pausing and revoking it stay with the role |
| `POST /keys/pause-all`, `POST /keys/resume-all` | `keys` change | [refuse every client key](management-api-v8.md#state-of-the-gateway), and end that. The first asks each time. Not for people limited to accounts |
| `POST /rules/start` | `settings` change | switches `account-scope` on, without a restart |
| `GET /gateway` | everyone | the [state of the gateway](management-api-v8.md#state-of-the-gateway) with its `address`. `rules`, `paused` and `keys` with `keys` see, `accounts` with `accounts` see |
| `GET /usage/stats`, `/usage/apps`, `/usage/prices`, `/usage/prices/compare`, `/usage/limits`, `/usage/forecast` | `usage` see | as in the management API. `/usage/prices/compare` has `upstream_host` only with `accounts` see. Not for people limited to accounts |
| `GET /usage/live` | `usage` see | the [event stream](management-api-v8.md#live-usage). It ends with `signed_out` or `no_right` when the session or the right does, and doesn't count as use of the session |
| `GET /events` | everyone | says which parts changed, see [what an open page shows](admin-page.md#what-an-open-page-shows). Ends like the stream above, and doesn't count as use of the session either |
| `GET /changes` | everyone | the same marks once, for a page whose stream doesn't get through |
| `GET /accounts/limits` | `accounts` see | the limits alone, as in `GET /accounts` |
| `GET /consumer-counts` | `keys` see | when each key was last used, and what counts towards its limits, as in `GET /consumers`. Somebody limited to accounts gets the own keys only |
| `GET /models` | `accounts` see | the [models](management-api-v8.md#models-a-key-can-use), with `keys` and `consumer` only with `keys` see |
| `GET /routing/answers?consumer=&model=` | `routing` and `keys` see | the same as `/consumers/<name>/answers` |
| `GET /logs/requests` | `logs` see | failed and refused requests: `result`, `consumer`, `account`, `model`, `kind`, `request_id` (whole, or its last 8 characters), `from`, `to`, `limit`, `before`. `has_text` says whether the request can be opened |
| `GET /logs/requests/text?id=` | `texts` see | the request itself, with secrets blanked. Written to the history |
| `GET /logs/messages` | `logs` see | what the gateway logs: `level`, `q`, `request`, `limit`, `before`. Without `texts` see a message ends at its first quote |
| `GET /config-versions`, `GET /config-versions/<id>` | `settings` see | [earlier configs](management-api-v8.md#config-versions). The list has `changed_by` and `replaced_by` only with `history` see. The second says what going back would change, and has an `etag` |
| `POST /config-versions/<id>/restore` | `settings`, `accounts` and `routing` change | `{"etag"}` from the route above. When the config changed since then it is refused with `config_changed`. Asks each time. A version that changes a provider address, a proxy or headers, or what the gateway fetches on its own (the sources of the model lists, the plugin store, `server.remote-lookups` and the other settings [listed with the route](management-api-v8.md)), is for owners: 403 `owner_only` with `paths`, which `GET /config-versions/<id>` lists as `owner_only` before |
| `GET /config-file` | `settings` see | whether the [config file is broken](management-api-v8.md#a-broken-config-file), and where. Has an `etag` |
| `POST /config-file/put-back` | `settings`, `accounts` and `routing` change | `{"etag"}` from the route above: writes the running settings over a broken file. Asks each time |

Going back never changes who gets in: everything under `management`, `management.people` included, the addresses,
`server.trusted-proxies` and the client keys stay as they are, and people aren't in the config at all.

An invite:

```json
{"name": "Bob", "role": "key-manager", "accounts": ["bob.json"], "hours": 24}
```

```json
{"status": "ok", "id": "77d1...", "link": "https://gateway.acme.test/admin#join=...", "expires": "2026-01-03T03:04:05Z"}
```

`accounts` has to be there: a list, or `null` for all of them. The link is shown this once and works once, for
24 hours unless `hours` says otherwise (up to 168). Its secret stands behind the `#`, which a browser doesn't
send, so no proxy logs it. Send it in the body of `/join`. A link ends early when it is taken back, or when who made it
is gone, switched off, may no longer invite or could no longer give that role. A link for a new password also ends
when who made it has come down to the rights of the person it is for: the rule for an equal counts again when it is
opened.

`client_keys` are the keys this person was shown, when they made or renewed them, or that a [computer](#computers) of
theirs got, and that still work:

```json
{"client_keys": [{"consumer": "bot", "fingerprint": "1a2b3c4d"}]}
```

They keep working when the person is removed. Revoke or renew those they should not have any more. The field is left
out for someone who may not see client keys, and `null` when the record can't be read. Keys made before a gateway had
people, with the management key or with `ay` are not in it until a computer of the person gets them.

## Who uses a key

A client key can have users: people whose [computers](#computers) get it by themselves. They say nothing about what the
key may do, and a key without users works like any other. Keys that were there before this have none.

- `POST /consumers` takes `users`, a list of person ids. A key is made with its users or not at all.
- `PATCH /consumers/<name>/users` takes `add` and `remove`, two such lists. Both can be left out. Whoever is in neither
  stays as they are, so a page that was opened earlier gives nobody a key back. Adding somebody who has the key already
  and removing somebody who doesn't is no error. The same person in both is 400 `invalid_body`.
- `"me"` is the person who asks, and for the management key the only owner: with none or several it is 409
  `choose_person`.
- `GET /consumers` has `"users": [{"id": "5f0c...", "name": "Ada"}]` for each key, with `"off": true` for somebody who is
  switched off.
- Without `people` see a person reads only themselves there, and in `other_users` how many others there are. They add
  or take away only themselves. Anybody else in a list is 403 `no_right`.
- Somebody limited to accounts chooses users only for keys they see, and can be a user only of keys within their
  accounts: 409 `outside_accounts`. When a key gets other accounts later, their computers lose it until it is within
  them again.
- Whoever adds a user hands the key out. So what only owners may renew only owners give to somebody: the gateway's own
  key (`gateway_key`), one that sees the usage of everyone (`sees_all_usage`) and the one of Ask AI
  (`ask_key_owner_only`), each a 409.
- A new key for a consumer keeps its users. Revoking it ends them, and a key made again under the name has none.
  Somebody who is removed is off every key. Somebody who is switched off stays in the list and gets nothing.
- Taking somebody off takes the key from their computers. It does not end the key: whoever copied it has it still, so
  renew it when that matters. `client_keys` of the person lists it until then.

## Computers

A person can connect computers, up to 10. `ay` on such a computer asks for the client keys its person uses and makes a
command for each. It has a token of its own, which opens the four routes below and nothing else: it is no client key, no
management key and no session, and none of these opens these routes.

To connect, the computer shows a code like `ABCD-EFGH` and a link. The person opens it, reads the name of the computer
and says yes with their password. Say yes only to a code you see on your own computer: whoever asked for it gets your
keys. With the management key `POST /v8/management/devices` does it without a code, see the
[management API](management-api-v8.md#computers).

These routes are below `/v8/device`. They answer wherever the back office does, by the same
[rules](#when-it-opens-on-other-devices), and are gone with `management.admin-page: off`. No answer may be stored, and no
request is in the request log.

| Route | Who | |
|---|---|---|
| `POST /connect` | anybody | `{"name": "MacBook"}`. Answers with `code`, `secret`, `url` and `expires`, 10 minutes later. 10 tries in 10 minutes for an address, then 429 `slow_down` |
| `POST /connect/finish` | who has the secret | `{"secret"}`: 202 `{"status": "waiting"}`, once 200 with `token` and `person`, and 410 `code_over` after that and for a wrong secret. After 10 wrong ones in 10 minutes an address gets 429 `slow_down` for more of them, and a right one still works |
| `GET /keys` | `Authorization: Bearer <token>` | the keys of the person now, with an `ETag`. `If-None-Match` gives 304 |
| `POST /keys/done` | the same | `{"revision"}`: this computer has them. 409 `revision_over` when they changed since, so it looks again |

```json
{"revision": "9f2c...", "person": {"id": "5f0c...", "name": "Ada"},
 "keys": [{"name": "claude-gmail", "key_sha256": "...", "provider": "claude", "accounts": 1,
           "paused": false, "ends_at": null, "key": "..."}]}
```

- `provider` is `claude`, `codex`, `copilot`, `gemini` or another one the gateway has, `mixed` when the accounts of the
  key have several, and `""` for a key without an account.
- A paused key stays in the list with `paused`, also while all keys are paused, and one that ends has `ends_at`, also
  when that is over: they can work again. A revoked key is not in it. While a renewed key overlaps with the old one, the new one is there.
- What a person may have is looked up at each request. 401 `signed_out` means the token is over. When the gateway can't
  read its keys or its people, it says so with another code (`read_failed`, `people_damaged`) and never with an empty
  list.
- The keys are the ones the gateway runs on. A config file that is half written or refused changes nothing here. After a
  save the answer waits until the gateway runs on it, and is 500 `read_failed` when it doesn't within 5 seconds. After a
  start it waits until the accounts are loaded.
- A code works once, for 10 minutes and until a restart. After 10 wrong ones in 10 minutes a person and an address wait
  (429 `slow_down`), with a right one too.
- A token ends when its computer is taken away, when the person is removed or switched off, when they choose a new
  password through a link, and after 90 days without use. The file has only its SHA-256.

`GET /me/devices` answers `{"devices": [...]}`, and `devices` of a person in `GET /people` is the same list:

```json
{"id": "91ab...", "name": "MacBook", "created": "2026-01-02T03:04:05Z", "last_seen": "2026-01-02T03:09:05Z",
 "waiting": [{"key": "claude-gmail", "change": "new"}]}
```

`waiting` is the difference between what this computer said it has and what it should have: `new`, `renewed`, `changed`
(paused, another end, other accounts) or `gone`. It is `null` for a reader without `keys` see, and while the keys can't
be read. `last_seen` is `null` until the computer asks for the first time.

## Open to other devices

For who may see `settings`; opening and closing for owners and the admin key only (`no_right` 403 for everybody else, whatever their role).

`GET /settings/other-devices`
```json
{"open": "yes", "now": "no", "restart_needed": true, "address": "https://gateway.acme.test",
 "missing": [{"code": "no_https", "message": "..."}], "proxy_here": false, "this_device": "gateway"}
```
- `open` is what is set, `now` what holds until the next restart. Both are `yes`, `requests_only` or `no`. `requests_only`: apps on other devices reach the gateway with a client key, but the back office does not open there. That is how a fresh gateway is.
- `restart_needed`: `open` and `now` differ. The back office part follows at once, the listener needs the restart.
- `address`: where people open the back office, null without `management.people.address`. That and https are set in the config file, not here.
- `missing`: what still keeps the back office shut elsewhere: `no_address`, `no_https`, `no_owner`. Opening works with the first two missing.
- `proxy_here`: a trusted proxy runs on the gateway's machine and brings others in. Then opening leaves the listener alone (no restart), and closing gives `requests_only`: only the proxy can stop those.
- `this_device`: `gateway` or `other`.

`POST /settings/other-devices/open` `{}` → the state above with `"status": "ok"`. Confirmed each time. 409 `no_owner` (no owner has a password), 409 `no_client_keys` (it would answer everyone without a key).
`POST /settings/other-devices/close` `{"accept_lockout"?: true}` → same. Not confirmed, except with `confirm-changes: always`. From another device 409 `locks_you_out` first: say that this device loses the back office at once and only the gateway's machine can open it again, then send `accept_lockout`. In a container everything outside of it is another device, the host too.
Codes of both: `config_changed` 409, `write_failed`, `read_failed`, `invalid_config` 500 / 422.

## Replace the admin key

`GET /settings/admin-key` → `{"replaceable": true, "reason": ""}`. `reason` is `key_from_environment` when it can't be. 

`POST /settings/admin-key/replace` `{}` → `{"status": "ok", "admin_key": "ayadm_..."}`. Owners and the admin key only, confirmed each time.
- The key is in this one answer and never again. Keep it out of storage, URLs and logs, and drop it when the box closes. If the answer gets lost, an owner with a password makes another one. Without such an owner, write a new key into `management.secret-key` of the config file.
- The old key stops at once. Every session of the admin key ends. The one that did it goes on in all its tabs, with the same tokens, and confirms with the new key from then on. People stay signed in.
- 409 `key_from_environment`: it comes from `MANAGEMENT_PASSWORD`. 409 `key_not_writable`: the gateway can't write its config file. `config_changed` 409, `invalid_config`, `read_failed` 500. In all of them the old key still works.

These need the new key by hand:
- `ay` and ay-bar, where they have the admin key
- scripts, `curl` calls and MCP clients that use the management API
- the file the installer wrote the first admin key to
- whatever makes the config file, when a template, a secret store or a deployment does. Otherwise the old key is back with the next one it writes

## Restart

`GET /settings/restart`
```json
{"can_restart": false, "why_not": {"code": "not_supervised", "message": "..."}, "running_requests": 3, "wait_seconds": 25}
```
`why_not` is null when it can. Codes:
- `not_supervised`: the gateway doesn't know of anything that would start it again. Say "restart it on the gateway's machine".
- `config_broken`: it wouldn't start again with this config file. `GET /config-file` says what is wrong.
- `restarting`: a restart has begun.

`POST /settings/restart` `{}` → `{"status": "ok", "running_requests": 3, "wait_seconds": 25}`. For roles that may change settings. It never asks for the password, not even with `confirm-changes: always`. The codes above come as 409.

It writes the history and answers first. Then it takes no new requests, lets the running ones finish for at most `wait_seconds`, and exits with code 75. `wait_seconds` is `server.shutdown-timeout` when that is set, 25 at most. WebSocket connections aren't waited for. New requests get no connection until it is back, they don't wait in a queue, so clients have to try again.

People stay signed in. The sessions of the admin key end with the process.

When the gateway offers it:
- launchd: the job of this very process has `KeepAlive`, always or after failures.
- systemd: the unit whose main process this is has `Restart=always` or `on-failure`, and no exit codes of its own that could get in the way.
- anything else, containers too: `server.supervised: true` in the config file says that something starts it again after a failure. Without such a thing the gateway stays stopped.

## Roles

A role has rights per area: `see`, `change` and `remove`. Changing and removing need seeing. [Ask AI](ask-ai.md) has one
right of its own, `use`, and is no role alone. `accounts` has `names` besides, the one right that stands without
`see`: [which account](#routes) a line of the usage, the logs and the history is about, and no list of accounts. A
role with `see` has it, and is saved without it. With `change` or `remove` and no `see` it is `invalid_rights`.

| Area | | Owner | Admin | Key manager | Viewer |
|---|---|---|---|---|---|
| `usage` | overview, tokens, limits. By account only with `accounts` names | see | see | | see |
| `keys` | client keys, templates, who would answer | all | all | all, own accounts | |
| `accounts` | signed-in accounts and provider keys. `names`: only which account the usage, the logs and the history are about | all | all | | names |
| `routing` | routing, retries, cooldowns | see, change | see, change | | |
| `logs` | warnings, errors, failed requests, how many accounts were tried. Which ones only with `accounts` names | see | see | | see |
| `texts` | the prompts and answers in them | see | see | | |
| `history` | the audit trail. Which account a line is about only with `accounts` names | see | see | | |
| `people` | people and roles | all | | | |
| `settings` | everything else, plugins, earlier configs | see, change | | | |
| `ask` | asking Ask AI | use | use | use | |

These four are fixed. Others are made with `POST /roles`:

```json
{"name": "On call", "rights": {"usage": ["see"], "logs": ["see"], "accounts": ["see", "change"]}}
```

- Every route has a rule in `internal/adminpage/access.go`. One without a rule is refused for everyone but
  owners, and a test fails until it has one.
- Nobody can give a role, change a role, make a link for or otherwise act on a person, when that takes a right they
  don't have (`beyond_rights`). An owner can only be changed by an owner or the management key. `names` counts
  like any right: a role with it is above the same role without it and below one with `accounts` see, and whoever
  gives someone the viewer role reads the names themselves.
- Whoever opens a link for a new password becomes that person. So someone with `people` change makes one only for
  people who may do less than they do, and for themselves. For an equal, one with the same rights or the same role, only
  an owner and the management key make it (`equal_rights`). Signing an equal out, switching them off and removing them
  stay possible.
- The same goes for the rights of an equal, or the link rule could be got around by giving them less first. Only an
  owner and the management key give an equal another role or other accounts (`equal_rights`), and only they change a
  role that an equal has or that one has oneself (`equal_role`). Someone who is invited with a role and has not
  joined yet counts like a person who has it. A new name is no right and stays possible. Someone
  removed and invited again under the same name is a new person, with no more than the one who invites may give.
- The last owner can't be removed, switched off or given another role, and neither can the last one with a
  password (`last_owner`).
- A role with nothing but `keys` can be limited to accounts, and `key-manager` has to be. Such a person sees and
  changes only keys whose accounts are all among theirs, listed one by one. A key with a pattern like
  `claude-*` could reach more later, so it isn't theirs.
- Refusals tell such a person nothing about the rest: any account that isn't theirs is `outside_accounts`, whether it
  exists or not, and a taken name is `name_in_use` without what has it.
- The same goes for following: such a person has a key follow only one they see, and any other is `not_found`. They
  change who answers a key only while all keys that follow it are theirs (`outside_accounts`).
- Such a person sees and uses key templates whose accounts are all among theirs. A template changes every key that uses
  it, so they can change or remove one only while all those keys are theirs. Otherwise it is `template_shared`, and
  has `"shared": true` in the list, without the names of the other keys. They can't see logs or tries.
- A template replaces the models and limits a key had. So such a person can lift a limit an owner set on a key among
  their accounts: with a template of their own that has none, or by detaching the key and giving it another one. What
  has to stay limited for them doesn't belong within their accounts.
- Client keys belong to the gateway. Those a person made keep working when the person is gone, see `client_keys`.
- Without `texts` the logs come without error texts, and log lines are cut where a quote begins.
- `settings` with `change` includes plugins, `account-scope` among them, which decides what keys reach. Give it
  only to someone who may have everything. `accounts` with `change` can send requests to any address.

## Failed sign-ins

- Wrong passwords: see [Passwords](#passwords). Wrong management keys: see [Sessions](admin-page.md#sessions).
- After 10 links from an address (for IPv6 a /64) that don't work, it gets 429 `slow_down` for the rest of 10 minutes.
  A link that works is looked at all the same.

## History

The [audit trail](management-api-v8.md#audit-trail) names the person in `person` and `person_id` for every
change made in the back office, and has lines for sign-ins, links, new passwords, computers, who uses a key, and changes
of people and roles.
Failed sign-ins are in it too, without the name that was typed: people type passwords there. It never has a password, a
link, a key, a code, a token or a hash.
A role with `history` see reads the names of a key's users in the lines about that key, also without `people` see.

The file has a size limit, so nobody may fill it as fast as they like:

- Every change a person makes has a line, and so has every request the gateway failed on, which can happen after the
  change was saved. A person can make 100 changes in 10 minutes and 1000 in a day. After that they get 429
  `too_many_changes`. Signing out is never refused.
- Shutting someone out has a limit of its own with the same numbers, so it works after all other changes are used up:
  removing a person, switching one off, ending their sessions, taking a computer of theirs away, a new password of one's own, taking back a link,
  and revoking a client key. Each still has its line. Switching off counts there only as `{"off": true}` alone, because
  a name or a role in the same request is an ordinary change.
- A request by a person that changes nothing leaves no line and doesn't count, like the same accounts or the same name
  again.
- These lines are limited to 20 in 10 minutes and 100 in a day. A line every 10 minutes says how many were left out.
  Each group has a limit of its own:
  - what strangers try
  - wrong management keys and passwords typed on this machine
  - per person: signing in
  - per person: signing out
  - per person: refused changes
  - per person: opening the settings in a login file
- The management key has none of these limits, for `ay` and other programs as for the page.

## The file

`admin-people.db`, next to `kv.db`, readable by the gateway's user only. It has hashes, nothing one
could sign in with. Every change is on the disk before it counts.

- **Missing**: a gateway without people. The management key works as before. Whoever deletes the file
  removes all people, and no session of theirs works.
- **Damaged, or from a newer version**: no person can sign in, no session works, and other devices are refused. The gateway
  says so in its log and leaves the file alone. The management key works on this machine. Put a backup
  back and restart, or call `POST /people/start-over`, which renames the file and begins without people.
- **Going back to 0.13 or older**: these versions open the file, and people sign in as before. They don't know who uses
  a key nor the computers, and leave both out of the file the first time they save it, which can be the next sign-in.
  After the update back, keys have no users and every computer has to be connected again. The keys themselves are in the
  config and work on in every version.

**Forgot the password?** An owner makes a link with `POST /people/<id>/link`. When there is no other owner, sign in with
the management key on the machine the gateway runs on and make the link there. Whoever opens it chooses a new password,
and their other sessions end.

**Someone else knew it?** Change it with `/me/password`, which signs out all other devices. They could also have let
others in, so look at what the history has since then:

- open invites and links for other people in `GET /people`. Take back those you don't know
- new people and changed roles
- new client keys, in `client_keys` of `GET /people/<id>`
- computers you don't know, in `devices` there. `/me/password` leaves them connected

## Updating from passkeys

Until 0.10 people signed in with a passkey. Those don't work any more, and nobody has a password yet:

1. Sign in with the management key on the machine the gateway runs on.
2. `GET /people` has everyone, with `"has_password": false`. Make a link for yourself with `POST /people/<id>/link` and
   choose a password.
3. Do the same for the others. Until an owner has a password, other devices are refused with `no_owner`.

People, roles and open links stay, and a link that was for another device now sets a password. All sessions of people end
once.

The areas `accounts` and `providers` are one now, `accounts`. A role of your own keeps the rights it had for both, so
nobody can do more than before: one with `see` and `change` for accounts and only `see` for providers has `see` now. The
log names each role that lost a right. Give it back with `PUT /roles/<id>` where it should have it.

Ask AI has a right of its own, `ask`. Of the fixed roles the viewer does not have it. A role of your own gets it once,
at the first start with this version, when it can change or remove something. One that only sees does not. The log names
the roles that got it. Change it with `PUT /roles/<id>`.

The file as it was is kept next to the new one as `admin-people.db.before-passwords-<time>`. When that copy can't be
written (no room, or the folder doesn't allow it), the file is not updated: the log says so, only the management key
works, and the next start tries again.

**Going back to 0.10** works with the file as it is. People, roles and passkeys are still in it, and people sign in with
their passkeys. 0.10 doesn't know passwords and leaves them out the first time it writes the file, and people who joined
since then have no passkey. So after the next update everyone needs a link again. To avoid that, keep a copy of
`admin-people.db` before you go back, and put it back with the update. A link for a new password that is open while you
go back adds a passkey there.
