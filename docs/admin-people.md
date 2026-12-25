# People, roles and passkeys

The [back office](admin-page.md) opens with the management key. It can also know people: each signs in
with a passkey (Touch ID, Face ID, a security key), has a role, and shows up by name in the history. With
people set up it can open on a phone and other devices too.

Nothing changes on a gateway that has no people and no `management.people.address`. The management key
keeps all rights, for the page as for `ay`, `curl` and MCP clients.

There is no screen for this yet. This page describes the API under `/admin/api` that one will use.

## Setting it up

1. On the machine the gateway runs on, open `http://localhost:8317/admin`. Not `127.0.0.1`: browsers tie a
   passkey to a name, and an IP address is none. From another computer a tunnel does it:
   `ssh -L 8317:localhost:8317 gateway.acme.test`.
2. Sign in with the management key and make the first person. They are an owner, with a passkey for
   `localhost`.
3. For other devices, give the gateway its https name:

   ```yaml
   server:
     trusted-proxies: [127.0.0.1]   # only with a proxy, needs a restart
   management:
     admin-page: remote
     people:
       address: "https://gateway.acme.test"
   ```

4. Make a link for another device and open it on the phone. That adds a passkey for the https name.

| Setting | |
|---|---|
| `management.people.address` | the https address other devices use, with a port if it isn't 443. No path, no IP address |
| `management.people.local-address` | the address on this machine if it isn't `localhost` with `server.port`, like `http://localhost:9000` for a tunnel. The name has to be `localhost` |

The name a passkey is for and the address it is accepted from come from these two settings, never from a
request. When the https name changes, passkeys for the old one stop working. Those for `localhost` stay.

## When it opens on other devices

All of this has to be true. Otherwise every request from elsewhere gets 403 with one of these codes:

| | |
|---|---|
| `not_allowed` | `management.admin-page` isn't `remote` |
| `no_address` | `management.people.address` is missing or isn't an https name |
| `no_https` | the request didn't come over the gateway's own TLS, and no proxy in `server.trusted-proxies` says `X-Forwarded-Proto: https`. What anyone else writes there doesn't count |
| `people_damaged` | the file with the people can't be read |
| `no_owner` | no owner has a passkey |

`other_devices.missing` in `GET /people` lists what is still to do.

`management.allow-remote` isn't needed. It is about the management key: while it is off, that key is
refused from elsewhere, on the page too. As soon as a gateway has people or an address for them, `allow-remote` and
`admin-page: remote` no longer open the page over plain http.

## Sessions

- `POST /session` (management key) and the passkey routes answer with a `token` and a cookie. Every
  request needs both: the cookie, and the token in `X-Ay-Admin-Token`. A request from another website is
  refused before that.
- A person's session ends after 7 days without use and after 30 days in any case. It outlives a restart of
  the gateway. One with the management key ends after 30 minutes, 12 hours, or at a restart, as before.
- The file has only the SHA-256 of cookie and token. It keeps at most 20 sessions a person; the one unused for
  longest goes first.
- Switching a person off, removing them or removing the passkey a session began with ends it at once.
- Requests that are already open are included. The gateway reads the whole request before it looks at rights, and
  looks the person up again right before it writes. Someone who lost a right by then gets 403 `no_right`, someone
  who was signed out 401 `signed_out`, and nothing changes.
- An account sign-in that a person began is saved only if they are still signed in and may still add accounts when it
  ends.
- A request has to arrive within 15 seconds. After that it gets 408 `body_missing`, and a confirmation made for it
  can still be used.
- Removing a passkey or ending sessions also takes back the person's open links for another device. One may
  have been made on the phone that is lost.

## Asking again

| | A person | The management key |
|---|---|---|
| ordinary changes | a passkey check within the last 10 minutes. Signing in counts as one | the key where [the page says so](admin-page.md#sessions) |
| revoking, removing, showing a new key, anything about people, roles or one's own passkeys | a check for exactly this action, used up by it | the key, each time |

A route that wants a check answers 403:

```json
{"error": "confirm_needed", "message": "Confirm this with your passkey.",
 "action": "POST /consumers/bot/revoke", "each_time": true}
```

Send `action` to `/confirm/options`, let the browser ask, send its answer to `/confirm`, then repeat the
request within 2 minutes. With `each_time: false` the action can be left out.

People never send `admin_key`. With the management key every route in the lists below that asks takes
`"admin_key"` in its body.

## Passkey questions

Four things ask for a passkey: signing in, confirming, joining and adding a passkey. They all work the same
way. The first request says where the page is open and gets a question:

```http
POST /admin/api/sign-in/options
Content-Type: application/json

{"origin": "https://gateway.acme.test"}
```

```json
{"options": {"publicKey": {"challenge": "...", "rpId": "gateway.acme.test", "userVerification": "required"}},
 "state": "eyJraW5k..."}
```

`origin` is `location.origin`. If it isn't one of the two configured addresses the answer is 409 `wrong_place`, and
the message says where to go. It is only a choice between those two; the browser signs the real address.

```js
const options = PublicKeyCredential.parseRequestOptionsFromJSON(q.options.publicKey)
const credential = await navigator.credentials.get({publicKey: options})
await post('/sign-in', {state: q.state, credential: credential.toJSON()})
```

For a new passkey it is `parseCreationOptionsFromJSON` and `navigator.credentials.create`. A question is good
for 5 minutes and one answer.

```json
{"token": "...", "version": "0.6.0", "idle_minutes": 10080,
 "person": {"id": "5f0c...", "name": "Ada", "role": "owner", "role_name": "Owner", "owner": true,
            "rights": {"usage": ["see"], "keys": ["see", "change", "remove"]},
            "accounts": null, "session": "91ab...", "confirmed_until": "2026-01-02T03:14:05Z"}}
```

`GET /session` returns the same `person`, so a page can hide what this person can't do. That is for looks:
the gateway checks each request.

## Routes

Everything is below `/admin/api`. Errors are `{"error": "<code>", "message": "<text to show>"}`.

Without a session:

| Route | |
|---|---|
| `GET /entry` | `people`, `damaged`, `places`, and `admin_key`: whether the key is taken from here |
| `POST /sign-in/options`, `POST /sign-in` | sign in with a passkey |
| `POST /join` | `{"link"}`: what a link is for, `name`, `role_name`, `another_device`, `expires` |
| `POST /join/options`, `POST /join/finish` | `{"link", "origin"}`, then `{"link", "state", "credential", "name"}`. Answers like a sign-in |

For everyone about themselves. With the management key these answer 409 `no_person`:

| Route | |
|---|---|
| `POST /confirm/options`, `POST /confirm` | `{"origin", "action"}`, then `{"state", "credential"}` |
| `GET /me` | own passkeys and sessions |
| `POST /me/passkeys/options`, `POST /me/passkeys` | add a passkey on this device. The first one asks |
| `PATCH /me/passkeys/<id>` | `{"name"}` |
| `POST /me/passkeys/<id>/remove` | asks. Not the last one |
| `POST /me/link` | `{"origin"}`: a link for another device, good for 15 minutes. Asks |
| `POST /me/sessions/<id>/end`, `POST /me/sessions/end` | sign out one device, or all others. Never asks |

For people with the rights for `people`, and the management key. All but the lists ask each time:

| Route | |
|---|---|
| `GET /people` | people, open links, `other_devices` |
| `GET /people/<id>` | one person, with `client_keys` |
| `POST /people/first/options`, `POST /people/first` | the first owner, management key only: `{"name", "origin", "admin_key"}`, then `{"state", "credential", "name"}` |
| `POST /invites` | `{"name", "role", "accounts", "hours", "origin"}` |
| `POST /invites/<id>/cancel` | take a link back |
| `PATCH /people/<id>` | any of `name`, `off`, and `role` with `accounts` |
| `POST /people/<id>/remove` | `{"confirm_name"}`. Answers with `client_keys` |
| `POST /people/<id>/link` | `{"hours", "origin"}`: a link for another passkey. For oneself it is good for 15 minutes at most |
| `POST /people/<id>/sessions/end`, `.../sessions/<id>/end` | sign them out |
| `POST /people/<id>/passkeys/<id>/remove` | |
| `GET /roles`, `POST /roles`, `PUT /roles/<id>`, `POST /roles/<id>/remove` | `{"name", "rights"}` |
| `POST /people/start-over` | put a damaged file aside, see below |

For keys, logs and settings, besides what the page uses already. The right is what a person needs. With the
management key every change takes `admin_key`:

| Route | Right | |
|---|---|---|
| `GET /consumers/<name>/answers?model=&account=` | `keys` see | [who would answer](management-api-v8.md#who-answers) a request of this key |
| `GET /key-templates` | `keys` see | the [key templates](management-api-v8.md#key-templates) |
| `POST /key-templates`, `PATCH /key-templates/<name>` | `keys` change | `{"name", "accounts", "models", "tokens_per_day", "tokens_per_month", "requests_per_minute"}`. `PATCH` takes no `name`, and `replace_edits` when asked for |
| `POST /key-templates/<name>/remove` | `keys` remove | `{"detach"}`. Asks each time |
| `PUT /consumers/<name>/template` | `keys` change | `{"template"}`. For a key made elsewhere also `confirm_name` |
| `POST /consumers/<name>/template/remove` | `keys` change | the key keeps its values |
| `POST /consumers` | `keys` change | takes `template` in place of `accounts`. Asks each time |
| `GET /tries` | `logs` see | the [accounts tried](management-api-v8.md#tries) for failed requests, and refusals. `consumer`, `account`, `result`, `request_id`, `limit` |
| `POST /consumers`, `PUT /consumers/<name>/note` | `keys` change | `note`, or `{"note"}`. The second never asks. The first also takes the [rules](management-api-v8.md#rules), and makes no key when one is wrong |
| `POST /consumers/<name>/key` | `keys` change | takes `overlap_minutes`. For the gateway's own key: owners only (`owner_only`), with `confirm_name` and an overlap (`overlap_needed`). Asks each time |
| `POST /consumers/<name>/overlap/end` | `keys` change | the old key stops now |
| `PUT /consumers/<name>/usage-access` | `keys` change, and `usage` see for `all` | `{"access": "own"}` or `all`. Never asks. Not for people limited to accounts |
| `POST /keys/pause-all`, `POST /keys/resume-all` | `keys` change | [refuse every client key](management-api-v8.md#state-of-the-gateway), and end that. The first asks each time. Not for people limited to accounts |
| `POST /rules/start` | `settings` change | switches `account-scope` on, without a restart |
| `GET /gateway` | everyone | the [state of the gateway](management-api-v8.md#state-of-the-gateway) with its `address`. `rules`, `paused` and `keys` with `keys` see, `accounts` with `accounts` see |
| `GET /usage/stats`, `/usage/apps`, `/usage/prices`, `/usage/limits`, `/usage/forecast` | `usage` see | as in the management API. Not for people limited to accounts |
| `GET /usage/live` | `usage` see | the [event stream](management-api-v8.md#live-usage). It ends with `signed_out` or `no_right` when the session or the right does, and doesn't count as use of the session |
| `GET /models` | `accounts` see | the [models](management-api-v8.md#models-a-key-can-use), with `keys` and `consumer` only with `keys` see |
| `GET /routing/answers?consumer=&model=` | `routing` and `keys` see | the same as `/consumers/<name>/answers` |
| `GET /logs/requests` | `logs` see | failed and refused requests: `result`, `consumer`, `account`, `model`, `kind`, `from`, `to`, `limit`, `before`. `has_text` says whether the request can be opened |
| `GET /logs/requests/text?id=` | `texts` see | the request itself, with secrets blanked. Written to the history |
| `GET /logs/messages` | `logs` see | what the gateway logs: `level`, `q`, `request`, `limit`, `before`. Without `texts` see a message ends at its first quote |
| `GET /config-versions`, `GET /config-versions/<id>` | `settings` see | [earlier configs](management-api-v8.md#config-versions). The list has `changed_by` and `replaced_by` only with `history` see. The second says what going back would change, and has an `etag` |
| `POST /config-versions/<id>/restore` | `settings`, `providers` and `routing` change | `{"etag"}` from the route above. When the config changed since then it is refused with `config_changed`. Asks each time |
| `GET /config-file` | `settings` see | whether the [config file is broken](management-api-v8.md#a-broken-config-file), and where. Has an `etag` |
| `POST /config-file/put-back` | `settings`, `providers` and `routing` change | `{"etag"}` from the route above: writes the running settings over a broken file. Asks each time |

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
is gone, switched off, may no longer invite or could no longer give that role.

`client_keys` are the keys this person was shown, when they made or renewed them, and that still work:

```json
{"client_keys": [{"consumer": "bot", "fingerprint": "1a2b3c4d"}]}
```

They keep working when the person is removed. Revoke or renew those they should not have any more. The field is left
out for someone who may not see client keys, and `null` when the record can't be read. Keys made before a gateway had
people, with the management key or with `ay` are not in it.

## Roles

A role has rights per area: `see`, `change` and `remove`. Changing and removing need seeing.

| Area | | Owner | Admin | Key manager | Viewer |
|---|---|---|---|---|---|
| `usage` | overview, tokens, limits | see | see | | see |
| `keys` | client keys, their templates, who would answer | all | all | all, own accounts | |
| `accounts` | signed-in accounts | all | all | | |
| `providers` | provider keys | all | all | | |
| `routing` | routing, retries, cooldowns | see, change | see, change | | |
| `logs` | warnings, errors, failed requests, accounts tried | see | see | | see |
| `texts` | the prompts and answers in them | see | see | | |
| `history` | the audit trail | see | see | | |
| `people` | people and roles | all | | | |
| `settings` | everything else, plugins, earlier configs | see, change | | | |

These four are fixed. Others are made with `POST /roles`:

```json
{"name": "On call", "rights": {"usage": ["see"], "logs": ["see"], "accounts": ["see", "change"]}}
```

- Every route has a rule in `internal/adminpage/access.go`. One without a rule is refused for everyone but
  owners, and a test fails until it has one.
- Nobody can give a role, change a role, make a link for or otherwise act on a person, when that takes a right they
  don't have (`beyond_rights`). An owner can only be changed by an owner or the management key.
- The last owner can't be removed, switched off or given another role, and neither can the last one with a
  passkey (`last_owner`).
- A role with nothing but `keys` can be limited to accounts, and `key-manager` has to be. Such a person sees and
  changes only keys whose accounts are all among theirs, listed one by one. A key with a pattern like
  `claude-*` could reach more later, so it isn't theirs.
- Refusals tell such a person nothing about the rest: any account that isn't theirs is `outside_accounts`, whether it
  exists or not, and a taken name is `name_in_use` without what has it.
- Such a person sees and uses key templates whose accounts are all among theirs. A template changes every key that uses
  it, so they can change or remove one only while all those keys are theirs. Otherwise it is `template_shared`, and
  has `"shared": true` in the list, without the names of the other keys. They can't see logs or tries.
- A template replaces the models and limits a key had. So such a person can lift a limit an owner set on a key among
  their accounts: with a template of their own that has none, or by detaching the key and giving it another one. What
  has to stay limited for them doesn't belong within their accounts.
- Client keys belong to the gateway. Those a person made keep working when the person is gone, see `client_keys`.
- Without `texts` the logs come without error texts, and log lines are cut where a quote begins.
- `settings` with `change` includes plugins, `account-scope` among them, which decides what keys reach. Give it
  only to someone who may have everything. `providers` with `change` can send requests to any address.

## Failed sign-ins

- Wrong management keys work as described in [Sessions](admin-page.md#sessions), and never affect passkeys.
- After 10 answers or links from an address (for IPv6 a /64) that prove nothing, it gets 429 `slow_down` for the rest
  of 10 minutes. A passkey that belongs to someone here and a link that works are looked at all the same, so nobody can
  lock out someone else.
- A passkey whose counter went back may have been copied and is refused with `passkey_copied`. Many synced passkeys
  don't count, so for them there is nothing to notice.

## History

The [audit trail](management-api-v8.md#audit-trail) names the person in `person` and `person_id` for every
change made in the back office, and has lines for sign-ins, links, new passkeys, and changes of people and roles.
Failed sign-ins are in it too.

The file has a size limit, so nobody may fill it as fast as they like:

- Every change a person makes has a line, and so has every request the gateway failed on, which can happen after the
  change was saved. A person can make 100 changes in 10 minutes and 1000 in a day. After that they get 429
  `too_many_changes`. Signing out is never refused.
- Shutting someone out has a limit of its own with the same numbers, so it works after all other changes are used up:
  removing a person, switching one off, ending their sessions, removing a passkey (one's own, too), taking back a link,
  and revoking a client key. Each still has its line. Switching off counts there only as `{"off": true}` alone, because
  a name or a role in the same request is an ordinary change.
- A request by a person that changes nothing leaves no line and doesn't count, like the same accounts or the same name
  again.
- These lines are limited to 20 in 10 minutes and 100 in a day. A line every 10 minutes says how many were left out.
  Each group has a limit of its own:
  - what strangers try
  - wrong management keys typed on this machine
  - passkeys that may have been copied
  - per person: signing in
  - per person: signing out, new names for passkeys, refused confirmations
  - per person: refused changes
  - per person: opening the settings in a login file
- The management key has none of these limits, for `ay` and other programs as for the page.

## The file

`admin-people.db`, next to `kv.db`, readable by the gateway's user only. It has public keys and hashes, nothing one
could sign in with. Every change is on the disk before it counts.

- **Missing**: a gateway without people. The management key works as before. Whoever deletes the file
  removes all people, and no session of theirs works.
- **Damaged, or from a newer version**: no person can sign in, no session works, and other devices are refused. The gateway
  says so in its log and leaves the file alone. The management key works on this machine. Put a backup
  back and restart, or call `POST /people/start-over`, which renames the file and begins without people.

**Lost the only passkey?** Sign in with the management key on the machine the gateway runs on, make a link with
`POST /people/<id>/link` and open it on the new device. Then remove the lost passkey and end the other sessions. **Lost
one of several?** Remove it first and make links after that, because removing it takes open links back. That covers
links for the same person only. Whoever had the phone could also have let others in, so look at what the history has
since then:

- open invites and links for other people in `GET /people`. Take back those you don't know
- new people, new passkeys and changed roles
- new client keys, in `client_keys` of `GET /people/<id>`
