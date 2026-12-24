# Back office

`http://127.0.0.1:<port>/admin` is a small page for the daily work on a gateway. It is part of the
binary and loads nothing from anywhere else. Sign in with the management key (`management.secret-key`).

- **Consumers**: every client key with its accounts, tokens and last use. Make one, change its
  accounts, replace its key, revoke it. Keys made elsewhere are shown but not changed here.
- **Accounts**: every signed-in account with its state, limits and consumers. Switch one on or off.
  Signing in stays with `ay login`.
- **Activity**: tokens by day, consumer and model, and the changes made to the gateway.

## Where it opens

| `management.admin-page` | |
|---|---|
| `local` (default) | this machine only, also when `allow-remote` is on |
| `remote` | wherever `management.allow-remote` lets management calls in. Put TLS in front |
| `off`, or anything else | nowhere, `/admin` answers 404 |

The setting applies without a restart. Without a management key there is no page, and
`disable-control-panel` has no effect on it. A request that a proxy on this machine passes on for
another client doesn't count as local.

## Sessions

- The sign-in runs the same check as the management API, with the same limit: 5 wrong keys stop
  admin access from that address for 30 minutes, on the page and on the API.
- A session ends after 30 minutes without use, after 12 hours, at sign-out, when the management key
  changes and when the gateway restarts. The gateway holds the key in memory for that time; the
  browser never stores it.
- The session cookie is `HttpOnly`, `SameSite=Strict`, limited to `/admin`, and `Secure` over https.
  Browsers send cookies to every port of a host, so each request also needs a token that only this
  page's origin can read.
- Making, replacing and revoking a key and switching an account off ask for the management key again.
- The page reaches a fixed list of management routes and never sends `force`. Its changes are in the
  [audit trail](management-api-v8.md#audit-trail) with the front `web`.

## Working on it

The files are in `internal/adminpage/web`, plain JavaScript modules without a build step. The page
runs under a Content-Security-Policy without inline script or style, so text from the API goes into
the document as text nodes only (`el()` in `ui.js`).
