# Upgrading to 0.9

The config and the store of 0.6 to 0.8 work as they are, and nothing has to be done before the update.

## What you may notice

- Client keys can ask for their own usage at `/v1/usage/stats`, `/v1/usage/prices` and `/v1/usage/live`.
  A key that should see everyone's usage has to be given that:
  `ay-gateway usage access acme all`.
- Usage has a cost: the list price of the model's maker, not what your plan bills. A model without a
  price shows as unpriced and is in no sum. Give it one under `observability.usage.usage-prices`.
- Requests that 0.6 to 0.8 counted have no cost at first. See below.
- Client keys can hold 80 live usage streams together, 20 more are kept for management.

## Usage from before the update

Logbook files can add what the gateway has not counted, while it runs:

```sh
ay-gateway usage import --fill-cost usage/*.jsonl
```

- Coming from 0.5 or older, this adds everything up to the moment 0.9 began to count, so the day of
  the update is complete.
- Coming from 0.6 to 0.8, `--fill-cost` gives the days those versions counted their cost and working time.
- It can be repeated: a record counts once.
- Imported with 0.9.0? It counted cached tokens of OpenAI-style providers twice. With 0.9.1, run
  `ay-gateway usage import --replace` once with all the files, without `--fill-cost`. See
  [import](management-api-v8.md#import).

## Going back

- 0.6 to 0.8 show and continue the usage without cost, and the rest is back after the next update.
- Versions before 0.6 count nothing. Whole days that one of them ran can be imported later. The day you
  go back and the day you return stay incomplete, because the gateway keeps a day it counted a part of as
  it is. So go back to 0.6 or later if you can.
- An older version ignores `usage-prices`. When it saves the config, that block becomes a comment, to be
  put back by hand.

## A broken config file

The gateway goes on with its last good settings when an edit breaks the file, but it doesn't start with a
broken one. Before a restart, look with `ay-gateway config check`. `ay-gateway config put-back`
writes the settings it runs on over the broken file and keeps that one as a copy.

More in [management-api-v8.md](management-api-v8.md): [cost](management-api-v8.md#cost),
[import](management-api-v8.md#import), [a broken config file](management-api-v8.md#a-broken-config-file).
