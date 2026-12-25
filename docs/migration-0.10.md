# Upgrading to 0.10

The config and the store of 0.6 to 0.9 work as they are, and nothing has to be done before the update.

## What you may notice

- Usage can be split by the program that made the requests: `group_by=app` in the usage statistics, and
  `ay-gateway usage apps` for the list per client key. See [programs](management-api-v8.md#programs).
- What was counted before, and what an import adds, has the app `(not recorded)`.
- To find the program, the gateway looks at the headers and, when they name none or only an SDK, at the
  start of the system prompt and the names of the tools. It keeps the result only.
- Asking a model about unknown programs is off until you set `observability.usage.app-recognition`.
- After a start, requests for models wait up to 10 seconds until the logins and their models are loaded.
  Before, the first ones failed with an unknown model. `/healthz` and `/v1/usage` answer at once.

## Going back

- 0.6 to 0.9 show and continue the usage without the programs. What they count has the app
  `(not recorded)` after the next update, and the rest is back.
- An older version ignores `usage-apps` and `app-recognition`. When it saves the config, these blocks
  become comments, to be put back by hand.
- Versions before 0.6 count nothing, see [migration-0.9.md](migration-0.9.md#going-back).
