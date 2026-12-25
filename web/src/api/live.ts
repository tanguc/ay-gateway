import { useEffect, useState } from "react";
import { send } from "./client";
import { ApiError } from "./errors";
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
export type LiveUsage = {
  at: string;
  day: string;
  timezone: string;
  totals: { today: UsageTotals; recent: UsageTotals & { seconds: number }; models: LiveModel[] };
  accounts: LiveAccount[];
};

export type Live = {
  state: "connecting" | "live" | "again" | "stopped";
  usage: LiveUsage | null;
  /** why it stopped: usage_access_changed, no_right, too_many_streams ... */
  reason?: string;
};

type Patch = { full?: boolean; totals?: Partial<LiveUsage["totals"]>; accounts?: LiveAccount[] } & Partial<Omit<LiveUsage, "totals" | "accounts">>;

/** The first event has everything, the next ones the parts that changed */
export function merge(now: LiveUsage | null, next: Patch): LiveUsage {
  if (next.full || !now) return next as LiveUsage;
  const over = <T>(old: T[], fresh: T[] | undefined, key: (one: T) => string) => {
    if (!fresh?.length) return old;
    const all = new Map(old.map((one) => [key(one), one]));
    for (const one of fresh) all.set(key(one), { ...all.get(key(one)), ...one });
    return [...all.values()];
  };
  return {
    ...now,
    ...next,
    totals: { ...now.totals, ...next.totals, models: over(now.totals.models, next.totals?.models, (m) => m.model) },
    accounts: over(now.accounts, next.accounts, (a) => a.account_ref),
  };
}

// reasons after which asking again gives the same answer
const final = ["usage_access_changed", "no_right", "signed_out", "not_found"];

/** The live numbers of the gateway, connected again by itself when the line drops */
export function useLive(on = true): Live {
  const [live, setLive] = useState<Live>({ state: "connecting", usage: null });
  useEffect(() => {
    if (!on) return;
    const stop = new AbortController();
    let wait = 1000;
    let timer: ReturnType<typeof setTimeout>;
    const connect = async () => {
      let reason = "";
      try {
        const answer = await send("GET", "/usage/live", undefined, { signal: stop.signal });
        await readEvents(answer, ({ event, data }) => {
          const body = JSON.parse(data);
          if (event === "end") reason = String(body.reason ?? "");
          if (event !== "usage") return;
          wait = 1000;
          setLive((old) => ({ state: "live", usage: merge(old.usage, body) }));
        });
      } catch (e) {
        if (stop.signal.aborted) return;
        reason = e instanceof ApiError ? e.code || String(e.status) : "";
        if (e instanceof ApiError && e.status === 404) reason = "not_found";
      }
      if (stop.signal.aborted) return;
      if (final.includes(reason)) return setLive((old) => ({ ...old, state: "stopped", reason }));
      setLive((old) => ({ ...old, state: "again", reason }));
      timer = setTimeout(connect, wait);
      wait = Math.min(wait * 2, 30_000);
    };
    void connect();
    return () => {
      stop.abort();
      clearTimeout(timer);
    };
  }, [on]);
  return live;
}
