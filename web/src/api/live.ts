import { useEffect, useState } from "react";
import { send } from "./client";
import { ApiError } from "./errors";
import { end } from "./session";
import { readEvents } from "./sse";
import type { UsageTotals } from "./usage";

export type LiveModel = { model: string; today: UsageTotals; recent: UsageTotals };
export type LiveAccount = {
  account_ref: string;
  account_name: string;
  provider: string;
  upstream_host?: string;
  today: UsageTotals;
  recent: UsageTotals;
  models: LiveModel[];
};
/** A key by its name in /usage/stats. A refused request counts for its key */
export type LiveConsumer = { consumer: string; today: UsageTotals; recent: UsageTotals };
export type LiveUsage = {
  at: string;
  day: string;
  timezone: string;
  totals: { today: UsageTotals; recent: UsageTotals & { seconds: number }; models: LiveModel[] };
  accounts: LiveAccount[];
  /** a gateway from before the split by key has none */
  consumers?: LiveConsumer[];
};

/** One request, while it runs and for 5 minutes after. See "Live usage" in docs/management-api-v8.md */
export type RequestLine = {
  id: string;
  started_at: string;
  /** left out while it runs */
  ended_at?: string;
  state: "running" | "ok" | "failed" | "refused";
  /** a code, see lib/reasons.ts */
  reason?: string;
  status?: number;
  consumer: string;
  app?: string;
  /** left out until an account is chosen, and for who may not know */
  account_ref?: string;
  account_name?: string;
  provider?: string;
  model?: string;
  input_tokens?: number;
  output_tokens?: number;
  cache_write_tokens?: number;
  cache_read_tokens?: number;
  /** left out when the model has no price */
  cost_usd?: string;
};
/** With its times in milliseconds. The end of one that runs is Infinity */
export type LiveRequest = RequestLine & { start: number; end: number };

export type Live = {
  state: "connecting" | "live" | "again" | "stopped";
  usage: LiveUsage | null;
  /** null when nobody asked for them, and from a gateway that has none */
  requests: LiveRequest[] | null;
  /** how far the clock of the gateway is ahead of this one, in ms */
  ahead: number;
  /** when the gateway was last heard, by its own clock */
  heard: number;
  /** why it stopped: usage_access_changed, no_right, too_many_streams ... */
  reason?: string;
};

type Patch = { full?: boolean; totals?: Partial<LiveUsage["totals"]>; accounts?: LiveAccount[]; consumers?: LiveConsumer[] } & Partial<Omit<LiveUsage, "totals" | "accounts" | "consumers">>;

/** The first event has everything, the next ones the parts that changed. Many at once cost little more than one */
export function merge(now: LiveUsage | null, ...patches: Patch[]): LiveUsage {
  const from = patches.findLastIndex((one) => one.full);
  const start = from >= 0 || !now ? (patches[Math.max(0, from)] as LiveUsage) : now;
  const rest = patches.slice(start === now ? 0 : Math.max(0, from) + 1);
  if (!rest.length) return start;
  const over = <T>(old: T[], fresh: T[], key: (one: T) => string) => {
    if (!fresh.length) return old;
    const all = new Map(old.map((one) => [key(one), one]));
    for (const one of fresh) all.set(key(one), { ...all.get(key(one)), ...one });
    return [...all.values()];
  };
  return {
    ...Object.assign({}, start, ...rest),
    totals: {
      ...Object.assign({}, start.totals, ...rest.map((one) => one.totals)),
      models: over(
        start.totals.models,
        rest.flatMap((one) => one.totals?.models ?? []),
        (m) => m.model,
      ),
    },
    accounts: over(
      start.accounts,
      rest.flatMap((one) => one.accounts ?? []),
      (a) => a.account_ref,
    ),
    consumers: over(
      start.consumers ?? [],
      rest.flatMap((one) => one.consumers ?? []),
      (c) => c.consumer,
    ),
  };
}

/** How long the gateway keeps a request that ended, and how many it keeps */
export const keeps = 300_000;
export const keepsMost = 2000;

type RequestPatch = { at: string; full?: boolean; requests: RequestLine[] | null };

const timed = (r: RequestLine): LiveRequest => {
  const start = Date.parse(r.started_at);
  return { ...r, start, end: r.state === "running" ? Infinity : Date.parse(r.ended_at ?? r.started_at) };
};

/** The first event has them all, the next ones those that changed. What ended too long ago leaves, as it does in the gateway */
export function mergeRequests(now: LiveRequest[] | null, ...patches: RequestPatch[]): LiveRequest[] {
  const from = patches.findLastIndex((one) => one.full);
  const all = new Map((from < 0 ? (now ?? []) : []).map((r) => [r.id, r]));
  for (const one of patches.slice(Math.max(0, from))) for (const r of one.requests ?? []) all.set(r.id, timed(r));
  const since = Date.parse(patches.at(-1)?.at ?? "") - keeps;
  const list = [...all.values()].filter((r) => !(r.end <= since));
  const over = list.length - keepsMost;
  if (over <= 0) return list;
  const oldest = new Set(
    list
      .filter((r) => r.end < Infinity)
      .sort((a, b) => a.end - b.end)
      .slice(0, over),
  );
  return list.filter((r) => !oldest.has(r));
}

// reasons after which asking again gives the same answer
const final = ["usage_access_changed", "no_right", "signed_out", "not_found"];

/** The gateway sends something every second. After this long the line is dead, as after the lid was closed */
const silence = 3500;
/** However much happens, a page is drawn four times a second at most */
const pace = 250;

/**
 * The live numbers of the gateway, connected again by itself when the line drops.
 * With `requests` also each request. A hidden tab has no line, and starts anew with everything when it is seen again.
 */
export function useLive(on = true, requests = false): Live {
  const [live, setLive] = useState<Live>({ state: "connecting", usage: null, requests: null, ahead: 0, heard: 0 });
  useEffect(() => {
    if (!on) return;
    const stop = new AbortController();
    let wait = 1000;
    let again: ReturnType<typeof setTimeout>;
    let drawing: ReturnType<typeof setTimeout> | undefined;
    let asleep = false;
    let line: AbortController | undefined;
    let usage: LiveUsage | null = null;
    let list: LiveRequest[] | null = null;
    let waiting: Patch[] = [];
    let changed: RequestPatch[] = [];
    let ahead = 0;
    let heard = 0;
    // did this line send requests? The gateway can be another one than before
    let sends = false;
    const take = () => {
      if (waiting.length) usage = merge(usage, ...waiting);
      if (changed.length) list = mergeRequests(list, ...changed);
      waiting = [];
      changed = [];
    };
    const draw = (state: Live["state"], reason?: string) => {
      clearTimeout(drawing);
      drawing = undefined;
      take();
      if (state === "live" && !sends) list = null;
      setLive({ state, usage, requests: list, ahead, heard: heard + ahead, reason });
    };
    const look = () => {
      if (document.hidden) {
        asleep = true;
        clearTimeout(again);
        line?.abort();
      } else if (asleep) {
        asleep = false;
        wait = 1000;
        clearTimeout(again);
        void connect();
      }
    };
    document.addEventListener("visibilitychange", look);
    const connect = async () => {
      let reason = "";
      const own = (line = new AbortController());
      let quiet = setTimeout(() => own.abort(), silence);
      const beat = () => {
        heard = Date.now();
        clearTimeout(quiet);
        quiet = setTimeout(() => own.abort(), silence);
      };
      let first = true;
      let latest = -Infinity;
      sends = false;
      try {
        const answer = await send("GET", "/usage/live", undefined, { query: requests ? { requests: 1 } : undefined, signal: AbortSignal.any([stop.signal, own.signal]) });
        await readEvents(
          answer,
          ({ event, data }) => {
            const body = JSON.parse(data);
            if (event === "end") reason = String(body.reason ?? "");
            if (event !== "usage" && event !== "requests") return;
            wait = 1000;
            // the way here only makes it less, so the highest is the closest
            const by = Date.parse(body.at) - Date.now();
            if (by > latest) ahead = latest = by;
            if (event === "usage") waiting.push(body);
            else {
              changed.push(body);
              sends = true;
            }
            // the requests come right behind the first numbers, and both are drawn together
            if (first && (usage || waiting.length) && (sends || !requests)) {
              first = false;
              draw("live");
            } else
              drawing ??= setTimeout(() => {
                first = false;
                draw("live");
              }, pace);
          },
          beat,
        );
      } catch (e) {
        reason ||= e instanceof ApiError ? e.code || String(e.status) : "";
        if (e instanceof ApiError && e.status === 404) reason = "not_found";
      } finally {
        clearTimeout(quiet);
        own.abort();
      }
      // another line can be there already, after a short look at another tab
      if (stop.signal.aborted || asleep || own !== line) return;
      if (reason === "signed_out") return end(true);
      if (final.includes(reason)) return draw("stopped", reason);
      draw("again", reason);
      again = setTimeout(connect, wait);
      wait = Math.min(wait * 2, 30_000);
    };
    if (document.hidden) asleep = true;
    else void connect();
    return () => {
      stop.abort();
      document.removeEventListener("visibilitychange", look);
      clearTimeout(again);
      clearTimeout(drawing);
    };
  }, [on, requests]);
  return live;
}
