import type { Query, QueryClient } from "@tanstack/react-query";
import { dayNow } from "@/lib/format";
import { store } from "@/lib/store";
import type { Account, AccountsAnswer, Limit } from "./accounts";
import { api, send } from "./client";
import { ApiError } from "./errors";
import type { KeyList, KeyUse } from "./keys";
import { end } from "./session";
import { readEvents } from "./sse";

// Nothing a visible page shows is older than a second. The gateway says which part
// changed, by a mark that is another one then, and the page asks for that part
// again. While nothing changes that is one short line a second. A hidden tab has
// no line, and compares the marks when somebody looks at it again.

type Marks = Record<string, string>;

/**
 * What is read again when a part changed: the first words of its query keys, and
 * the parts it is made of. A new query needs a line here, or it stays as it was
 * when the page opened. The parts are those of internal/api/server_changes.go.
 */
export const reads: [key: string[], parts: string[]][] = [
  [["accounts"], ["accounts", "config"]],
  [["accounts-models"], ["accounts", "models", "config"]],
  [["accounts-settings"], ["accounts", "config"]],
  [["accounts-limits"], ["limits"]],
  [["forecast"], ["limits", "accounts"]],
  [["keys"], ["config", "people"]],
  [["setup"], ["config"]],
  [["gateway"], ["config", "accounts", "usage"]],
  [["config-file"], ["config"]],
  [["config-versions"], ["config"]],
  [["settings"], ["config"]],
  [["models"], ["models", "accounts", "config"]],
  [["prices"], ["prices", "accounts", "config"]],
  [["routing"], ["accounts", "limits", "config"]],
  [["people"], ["people"]],
  [["roles"], ["people"]],
  [["me"], ["me"]],
  [["computers"], ["me"]],
  [["audit"], ["history"]],
  [["history"], ["history"]],
  [["logs", "requests"], ["logs"]],
  [["logs", "one"], ["logs"]],
  [["logs", "messages"], ["messages"]],
  [["usage", "limits"], ["limits"]],
  [["usage", "stats"], ["usage", "config"]],
  [["usage", "day"], ["usage", "config"]],
  [["usage", "apps"], ["usage", "config"]],
  [["ask", "settings"], ["config"]],
];

/** The parts of a list that move with every request have a small route of their own, so the list stays where it is */
export const patches: { key: string[]; parts: string[]; read: (client: QueryClient, signal: AbortSignal) => Promise<void> }[] = [
  {
    key: ["accounts"],
    parts: ["limits", "seen"],
    read: async (client, signal) => {
      const { limits } = await api.get<{ limits: Record<string, Limit[]> }>("/accounts/limits", { signal });
      client.setQueryData<AccountsAnswer>(["accounts"], (now) => now && withLimits(now, limits));
    },
  },
  {
    key: ["keys"],
    parts: ["usage"],
    read: async (client, signal) => {
      const counts = await api.get<Counts>("/consumer-counts", { signal });
      client.setQueryData<KeyList>(["keys"], (now) => now && withCounts(now, counts));
    },
  },
];

const none: Limit[] = [];

export function withLimits(answer: AccountsAnswer, limits: Record<string, Limit[]>): AccountsAnswer {
  const fresh = <T extends { id: string }>(row: T): T => ("limits" in row && ((row as unknown as Account).kind === "plan" || row.id in limits) ? { ...row, limits: limits[row.id] ?? none } : row);
  return { ...answer, accounts: answer.accounts.map(fresh), ...(answer.list && { list: answer.list.map(fresh) }) };
}

export type Counts = { last_used_at: Record<string, string>; use: Record<string, KeyUse> };

export function withCounts(list: KeyList, { last_used_at, use }: Counts): KeyList {
  return {
    ...list,
    consumers: list.consumers.map((k) => ({ ...k, last_used_at: last_used_at[k.name] ?? k.last_used_at, use: use[k.name] ?? k.use })),
    unnamed_list: list.unnamed_list.map((k) => ({ ...k, last_used_at: last_used_at[k.usage_name ?? ""] ?? k.last_used_at })),
  };
}

const starts = (key: readonly unknown[], with_: string[]) => with_.every((word, i) => key[i] === word);

/** Days that are over have their last number */
export function isOver(key: readonly unknown[], today: string) {
  const [, what, of, to] = key as [string, string, unknown, unknown];
  if (key[0] === "accounts-limits") return typeof key[3] === "string" && !!today && key[3] < today;
  if (key[0] !== "usage") return false;
  const last = what === "stats" ? (of as { to?: string } | undefined)?.to : what === "day" ? of : to;
  if (what === "apps") return of === "since";
  if (typeof last !== "string" || !last) return false;
  // a day of the gateway, or a moment
  return last.length === 10 ? !!today && last < today : Date.parse(last) < Date.now() - 120_000;
}

type Job = { busy: boolean; due: boolean };

/** Reads parts again: each at most once in `gap` ms, never twice at a time, and once more when it changed meanwhile */
export class Reader {
  #jobs = new Map<object, Job>();
  #stop = new AbortController();
  constructor(
    readonly client: QueryClient,
    readonly gap = 700,
  ) {}

  stop() {
    this.#stop.abort();
  }

  changed(parts: Iterable<string>) {
    const some = new Set(parts);
    const hit = (of: string[]) => of.some((part) => some.has(part));
    for (const one of reads) if (hit(one[1])) void this.#run(one, () => this.#again(one[0]));
    for (const one of patches) if (hit(one.parts)) void this.#run(one, () => this.#patch(one));
  }

  async #run(of: object, read: () => Promise<unknown>) {
    const job = this.#jobs.get(of) ?? { busy: false, due: false };
    this.#jobs.set(of, job);
    job.due = true;
    if (job.busy) return;
    job.busy = true;
    while (job.due && !this.#stop.signal.aborted) {
      job.due = false;
      const began = Date.now();
      await read().catch(() => {});
      // something slow is asked for less often, so that it is never most of what the gateway does
      const took = Date.now() - began;
      await new Promise((done) => setTimeout(done, Math.max(this.gap - took, took * 3, 0)));
    }
    job.busy = false;
  }

  /** What is on screen is read now. The rest only counts as old, and is read when somebody opens it */
  async #again(key: string[]) {
    const today = dayNow();
    const predicate = (q: Query) => starts(q.queryKey, key) && !isOver(q.queryKey, today);
    // a first answer on its way is not asked for again, and can be from before the change
    const first = this.client.getQueryCache().findAll({ predicate, fetchStatus: "fetching" }).some((q) => q.state.data === undefined);
    await this.client.invalidateQueries({ predicate });
    if (first) await this.client.invalidateQueries({ predicate });
  }

  async #patch(one: (typeof patches)[number]) {
    const find = () => this.client.getQueryCache().find({ queryKey: one.key, exact: true }) as Query | undefined;
    if (!find()?.isActive()) return this.client.invalidateQueries({ queryKey: one.key, exact: true });
    // a list on its way can be from before, so it goes first
    for (let i = 0; i < 20 && find()?.state.fetchStatus === "fetching"; i++) await new Promise((done) => setTimeout(done, 50));
    await one.read(this.client, this.#stop.signal);
  }
}

/** live: told by the gateway. asking: once a second, when that does not get through. lost: no answer */
export type Line = "connecting" | "live" | "asking" | "lost";
export const line = store<Line>("connecting");
/** When the gateway was last heard */
let heardAt = Date.now();
export const lastHeard = () => heardAt;

let seen: Marks | null = null;

/** The marks from before a page asks for its data: what changes after them is told */
export async function firstMarks() {
  seen = null;
  const { parts } = await api.get<{ parts: Marks }>("/changes");
  seen = parts;
}
export const forgetMarks = () => (seen = null);

/** What changed since the last marks. Without any from before all of it */
export function news(before: Marks | null, now: Marks) {
  return Object.keys(now).filter((part) => before?.[part] !== now[part]);
}

/** The gateway sends something each second */
const silence = 2500;
const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((done) => {
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", () => (clearTimeout(timer), done()), { once: true });
  });

/** Keeps the pages up to date until the returned function is called */
export function watchChanges(client: QueryClient) {
  const reader = new Reader(client);
  let awake: AbortController | null = null;

  const take = (parts: Marks, state: Line) => {
    heardAt = Date.now();
    const some = news(seen, parts);
    seen = { ...seen, ...parts };
    if (some.length) reader.changed(some);
    // what failed while nobody answered has not changed for it
    if (line.get() === "lost") void client.refetchQueries({ type: "active", predicate: (q) => !!q.state.error });
    line.set(state);
  };

  /** One stream until it ends. True when it is not worth another try soon */
  const listen = async (signal: AbortSignal) => {
    const own = new AbortController();
    const both = AbortSignal.any([signal, own.signal]);
    let quiet = setTimeout(() => own.abort(), silence);
    let heard = false;
    try {
      await readEvents(
        await send("GET", "/events", undefined, { signal: both }),
        ({ event, data }) => {
          if (event === "end" && JSON.parse(data).reason === "signed_out") end(true);
          if (event !== "changes" || signal.aborted) return;
          heard = true;
          take(JSON.parse(data), "live");
        },
        () => {
          clearTimeout(quiet);
          quiet = setTimeout(() => own.abort(), silence);
          heardAt = Date.now();
        },
      );
    } catch {
      // asked for instead
    } finally {
      clearTimeout(quiet);
      own.abort();
    }
    return heard;
  };

  const streams = async (signal: AbortSignal) => {
    for (let pause = 1000; !signal.aborted; ) {
      pause = (await listen(signal)) ? 1000 : Math.min(pause * 2, 30_000);
      if (signal.aborted) return;
      if (line.get() === "live") line.set("asking");
      // not all pages at once after a restart
      await wait(pause * (0.5 + Math.random() / 2), signal);
    }
  };

  const asks = async (signal: AbortSignal) => {
    // the stream goes first
    await wait(1000, signal);
    while (!signal.aborted) {
      if (line.get() !== "live") {
        try {
          const { parts } = await api.get<{ parts: Marks }>("/changes", { signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) });
          if (!signal.aborted && line.get() !== "live") take(parts, "asking");
        } catch (e) {
          if (signal.aborted) return;
          if (!(e instanceof ApiError) || e.code === "unreachable") line.set("lost");
        }
      }
      await wait(1000, signal);
    }
  };

  const look = () => {
    if (document.hidden) {
      awake?.abort();
      awake = null;
    } else if (!awake) {
      awake = new AbortController();
      void streams(awake.signal);
      void asks(awake.signal);
    }
  };
  document.addEventListener("visibilitychange", look);
  look();
  return () => {
    document.removeEventListener("visibilitychange", look);
    awake?.abort();
    awake = null;
    reader.stop();
  };
}
