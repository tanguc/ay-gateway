# Ask AI

A chat in the [back office](admin-page.md) that answers questions about the gateway and prepares changes. It is off until an
owner chooses a client key and a model for it. The page for it comes later: this is what the gateway does, and the
[HTTP contract](#http-contract).

```yaml
management:
  ask-ai:
    consumer: "ask-ai"     # a client key of this gateway
    model: "acme-large-1"  # any model that key reaches
    per-day: 100           # questions of one person in 24 hours
```

The setting applies without a restart. Questions are ordinary requests of that client key: its accounts, rules and limits
count, and the usage shows them under its name with the program `ay-back-office`. Give it a key of its own to see and
limit what it costs. The model needs tool calls. The gateway translates them for every provider.

**Which key can answer.** A client key with a name whose accounts were chosen one by one, or that
[follows](management-api-v8.md#accounts-order-and-shares) such a key. A key that reaches accounts by a pattern
(`claude-*`), a whole group (`scope:<name>`) and a key without a name can't: an account that is added later would get everybody's questions without anybody having chosen it.
`PUT /ask/settings` answers 409 `ask_key_not_exact` for such a key, `GET /ask/settings` lists only the ones that can,
and a config that names another one leaves Ask AI in the state `no_key`.

**That key is for owners.** Whatever answers behind it reads the questions of everybody and what the tools return. So
only an owner and the admin key can change the key itself (its accounts, order, template, rules and pause, its note, a
new key, the end of an overlap, taking a change back, revoking it, making one of that name again) and the key it
follows or the template its accounts come from. Everybody else with the right for keys gets 409 `ask_key_owner_only`. The accounts the
key reaches are for owners in the same way: their provider keys, address, proxy, ranks, models, group, whether they
are on, a new sign-in to one of them, and going back to an earlier config that changes one. [People and roles](admin-people.md#the-key-of-ask-ai) has the routes. `GET /accounts` marks them with
`"ask_ai": true`.
`GET /consumers` marks the key with `"ask_ai": true`. Pausing all keys stops it like the others and stays with the role.

**Asking is a right of the role**, `ask` with the act `use`. Owners, admins and key managers have it, viewers do not,
and a role of your own has it when it was given: `{"rights": {"keys": ["see"], "ask": ["use"]}}`. `GET /ask` says
`"may_ask"`. Without the right it says `{"may_ask": false}` and nothing else, and every other route of Ask AI answers
403 `no_right`: asking, accepting or refusing a card, reading or deleting a conversation. The conversations of a
person who lost the right are dropped on all their devices at the next such request, so they don't come back with
the right. The [roles](admin-people.md#roles) say what roles from before this right get.

## What it can do

- **It has the rights of the person who asks.** Each tool calls a route of the back office with that person's session, so the
  role, the limit to some accounts and the limits on changes are checked there. Tools the role does not allow are not
  offered. For a person who does not see accounts the tools return what the page gets: how many accounts a key
  or a request has, and [no id or name of any](admin-people.md#routes). With the names of accounts alone the usage, the
  logs and the history name them, as on the page.
- **It reads at once and changes nothing.** A change is a card with the exact request, written by the gateway. It runs when
  the person accepts it with a request of their own, within 5 minutes and once. The gateway works the card out again at that
  moment and refuses it when anything it shows is different by then. The model doesn't know the id of a card and has no tool
  to accept one.
- **Confirmations stay.** What asks for the password or the admin key on the page asks for it here. It goes with the accept
  request to that one operation.
- **The history shows it.** Such a change has `with_ai` next to the name of the person.

Besides keys, accounts, settings and people it can prepare: a key's order, shares and note, a key that follows another, a new key with a time in which the old
one still works, the pause of all keys and its end, the start of the access rules, and the order of the keys of a bought
account.

It can list provider keys and switch one off or on. It can't add, replace or remove provider keys, set an address, a
proxy or plugin values, sign in accounts, make sign-in links for people who are there already, change passwords, roles or
its own settings, open the back office to other devices, replace the admin key, restart the gateway, or open a failed
request. The back office refuses these to it even if a tool asked.

## What the model gets to see

The question, the page that is open and what the tools return: names, notes, usage, settings, the history, and log
lines without what they quote. It goes to the provider behind the chosen key.

It gets no email address. The ids and login files of accounts carry them, and the tools take those, so every address in
a text for the model is replaced by a stand-in like `mail-3@hidden`, the same one for the whole conversation. The model
names an account by its label, its id and its file with the stand-in in them. What it writes goes back the other way:
in the answer and on a card the person reads the address, and a tool gets the real id. This holds for every address,
also one in a note, in a log line or in the question, with letters of any script, written with `%40` as in the address
of a request, or with a host without a dot (`root@intranet`). An address comes back in the spelling it had. A text that
only looks like a stand-in, written by somebody into a note, gets a stand-in of its own and comes back as that text.
What the gateway's log leaves of a key, like `sk-a...wxyz`, is taken out as well.

Of a client key it gets the name and the fingerprint, not its last characters. The fingerprint stays because it is how
a tool names a key that has no name (`unnamed_key_set_note`, `unnamed_key_name`, `unnamed_key_revoke`) and a key of a bought account.

It never gets client keys, provider keys, the admin key, tokens, passwords, sign-in links or session ids. All texts go
through one redaction, which knows the secrets in the config and in the login files and blanks what looks like one. A new
key or link is in the answer to the accept request only. The texts of requests and answers that pass the gateway are not
available to it.

Names, notes and log lines can hold text that tries to give the model orders. They reach it fenced as data. When a model
follows them anyway, the worst that comes of it is a card the person sees in full.

## What is kept

Conversations are in memory only, per session. They end at sign-out, after 30 minutes without use and with the gateway. Their
texts are in no log, also not with `request-log` or `error-request-logs`. A plugin that keeps requests sees them like any
other request of that key.

The count of questions is kept per person, for 24 hours from the first question, in the file with the people
(`admin-people.db`). A restart of the gateway does not start it again. The admin key has one count of its own. A gateway
without that file counts in memory. When the file is there but can't be written (a full disk, a read-only folder), the
questions it did not take are counted in memory on top of what it has. After 3 of them in a row Ask AI answers 503
`count_failed` to everybody until the file takes a count again.

| Limit | |
|---|---|
| Question | 8000 characters |
| Steps of one answer | 10, with 8 tools each |
| One tool result, all of an answer | 24 KB, 200 KB |
| What the model writes in one answer, all steps | 1 MB |
| What a conversation shows | 300 items and 1 MB. The oldest go, and a note stands in their place |
| What the model gets of a conversation | 300 KB. The oldest questions go first; of one question that is longer alone, what its tools read goes |
| Time of one answer | 5 minutes |
| Open cards of a conversation | 10 |
| Conversations of a session | 10 |
| Answers at the same time | 1 per session |

## HTTP contract

Paths are below `/admin/api`. Every request needs the session cookie and `X-Ay-Admin-Token`, like the rest
of the page. Bodies are JSON. An error is `{"error": "<code>", "message": "<text to show>"}`.

| Route | |
|---|---|
| `GET /ask` | is it on, what is left today, open conversations |
| `POST /ask` | ask. Answers with an event stream |
| `GET /ask/conversations/<id>` | what was said, to show it again after a reload |
| `DELETE /ask/conversations/<id>` | forget it, and stop its answer |
| `POST /ask/cards/<id>/accept` | make the change a card shows |
| `POST /ask/cards/<id>/dismiss` | refuse it |
| `GET /ask/settings`, `PUT /ask/settings` | owners and the admin key only |
| `GET /ask/models?consumer=<name>` | owners and the admin key only: models that key reaches |

### GET /ask

```json
{"state": "ready", "model": "acme-large-1", "per_day": 100, "left_today": 97, "running": false, "may_set": true,
 "conversations": [{"id": "c-5f0c", "title": "who used the most today?", "updated": "2026-01-02T03:04:05Z"}]}
```

`state` is `ready`, `off` (no owner has chosen a key and a model) or `no_key` (the chosen consumer has no key).
`may_set` says whether this person can change that. Conversations live in memory: they end at sign-out, after 30
minutes without use and with the gateway. A session has 10 at most, the oldest goes first.

### POST /ask

```json
{"conversation": "c-5f0c", "text": "pause the key of bot", "context": {"page": "keys", "object": "bot"}}
```

Leave `conversation` out for a new one. `text` has 8000 characters at most, `page` and `object` 200 each; `context`
is optional and only a hint. The gateway does not trust it: the model gets it with the other data, never as an
instruction, and a `page` that is not a word in small letters is left out. The page sends `object` only when it is the
name of a key or an account it has loaded, because the rest of an address can be written by whoever made the
link. To stop an answer, abort the request.

Refused before the stream starts, as plain JSON:

| Status | Code | |
|---|---|---|
| 400 | `invalid_body`, `too_long`, `nothing_asked` | |
| 404 | `conversation_gone` | start a new one |
| 409 | `ask_off`, `ask_no_key` | see `state` |
| 409 | `answer_running` | one answer at a time per session |
| 429 | `daily_limit` | per person, over 24 hours |
| 503 | `count_failed` | the file with the counts can't be written |

Otherwise 200 with `Content-Type: text/event-stream`. Each event is `event: <name>` and one line `data: <JSON>`.
Lines that start with `:` keep the connection open. Read it with `fetch`, because `EventSource` can't send the token.

| Event | Data |
|---|---|
| `start` | `{"conversation": "c-5f0c", "left_today": 96}` |
| `text` | `{"text": "..."}`, the next piece of the answer |
| `tool` | `{"id": "t1", "name": "consumers_list", "says": "Looking at the client keys", "state": "started"}`, later the same `id` with `"state": "done"` or `"failed"` |
| `card` | a card, see below. Nothing has changed yet |
| `error` | `{"code": "...", "message": "..."}`. `done` follows |
| `done` | `{"reason": "end"}`: `end`, `length`, `rounds` (too many steps), `timeout` or `error`. Always the last one |

An answer that was stopped by signing out ends with `done` and `error`, without an `error` event.

Codes in `error`: `model_failed` (with the gateway's reason in `message`), `signed_out`, `too_many_rounds`, `timeout`, `internal_error`.

The text comes from a model that has read names and notes other people wrote. Show it as text or as Markdown without
images and raw HTML, and show where a link goes.

### A card

```json
{"id": "k-91ab", "conversation": "c-5f0c", "state": "open", "tool": "consumer_set_accounts",
 "title": "Change the accounts of \"bot\"",
 "text": "Accounts that are left out stop working for this key at once. The key stays the same.",
 "changes": [{"label": "Accounts", "before": "one.json", "after": "one.json, two.json"}],
 "operation": {"method": "PUT", "path": "/consumers/bot/accounts", "body": {"accounts": ["one.json", "two.json"]}},
 "destructive": true, "confirm": "maybe", "type_name": "maybe", "typed_name": "bot",
 "digest": "3f1c...", "expires": "2026-01-02T03:09:05Z"}
```

The gateway writes all of it, not the model. Show `title`, `text`, `changes` and, on demand, `operation`: that is exactly
the request that runs. `changes[].before` is left out when there is none.

| Field | |
|---|---|
| `state` | `open`, `running`, `done`, `failed`, `dismissed`, `expired` |
| `confirm` | whether accepting asks for the password or the admin key: `no`, `yes`, or `maybe` where it depends on what changes. A hint, the answer to accept decides |
| `destructive` | something is lost or stops working: mark the button |
| `type_name` | `yes`: ask for the name of what goes and send it as `confirm_name`. `maybe`: only after `protected` or `name_mismatch`. `no` |
| `typed_name` | the name to type, left out with `no` |
| `expires` | 5 minutes after it was made |

### POST /ask/cards/&lt;id&gt;/accept

```json
{"conversation": "c-5f0c", "digest": "3f1c...", "password": "...", "admin_key": "...", "confirm_name": "bot"}
```

`conversation` and `digest` come from the card. The rest is only needed when asked for: `password` for a person,
`admin_key` for a session of the admin key, `confirm_name` for a name to type. They go to the operation and never into
the conversation. Any other field is refused with `invalid_body`.

A person can also confirm first with `POST /confirm` for the `action` that `confirm_needed` names, and then accept without a
password. It is the action of the card, not of the accept route: `PUT /consumers/bot/accounts`.

```json
{"status": "ok", "result": {"name": "bot", "key": "..."}, "card": {"state": "done"}}
```

`result` is the answer of the operation, the same as when the page calls it. A new key or link is in there **once**: show it
now, it is neither kept nor told to the model.

When it doesn't work the answer has the status, `error` and `message` of the operation, and the `card` next to it. With
`card.state` `open` it can be accepted again, for example after `confirm_needed`, `wrong_password`, `key_missing`, `wrong_key`, `locked`, `busy`, `name_mismatch`,
`protected` or `too_many_changes`. `failed` cards are over. Codes of the card itself:

| Status | Code | |
|---|---|---|
| 404 | `card_gone` | unknown, of another session or another conversation |
| 409 | `card_changed` | `digest` isn't that of the card |
| 409 | `card_used` | accepted, dismissed or running already |
| 409 | `state_changed` | what the card shows as `before` is no longer so. Ask again |
| 410 | `card_expired` | |

`dismiss` takes `{"conversation"}` and answers `{"status": "ok", "card": {...}}`.

### GET /ask/conversations/&lt;id&gt;

```json
{"id": "c-5f0c", "running": false, "items": [
  {"type": "question", "text": "pause the key of bot"},
  {"type": "tool", "id": "t1", "name": "consumers_list", "says": "Looking at the client keys", "state": "done"},
  {"type": "text", "text": "Here is the change:"},
  {"type": "card", "card": {}},
  {"type": "error", "code": "model_failed", "message": "..."}]}
```

### Settings

`GET /ask/settings`: `{"consumer": "ask-ai", "model": "acme-large-1", "per_day": 100, "state": "ready", "consumers": ["ask-ai", "bot"]}`

`PUT /ask/settings`: `{"consumer", "model", "per_day", "admin_key"}`. `consumer` and `model` go together; both empty turns it
off. `per_day` is 1 to 10000, 0 for the default of 100. It always asks for a confirmation. The gateway takes the change
within a second or two, so read `GET /ask` until `state` follows. Codes: `invalid_value`, `consumer_gone`, `ask_key_not_exact`.

`GET /ask/models?consumer=bot`: `{"models": ["acme-large-1", "acme-small-1"]}`. Codes: `consumer_gone`, `ask_key_not_exact`, `models_unavailable`.

### History

`GET /audit` entries of a change made from a card have `"with_ai": true`. Show them as `NAME, with AI`; for the admin key
as `Admin key, with AI`. The `changed_by` and `replaced_by` of `GET /config-versions` have the same field.

### New routes of the page

The assistant needed them, and the page can use them too:

| Route | Right | |
|---|---|---|
| `GET /usage/stats`, `/usage/apps`, `/usage/prices`, `/usage/limits` | usage see | as [the management routes](management-api-v8.md) below `/v8/management/observability/usage` |
| `PATCH /consumers/<name>/rules` | keys change | body as in the management API, with `admin_key` and `confirm_name` as for the accounts. Asks only with `management.confirm-changes: always` |
