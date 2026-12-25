# Upgrading to 0.11

The config and the store of 0.6 to 0.10 work as they are, and nothing has to be done before the update.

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
