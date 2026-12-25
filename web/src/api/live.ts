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

/** The gateway sends something every 15 seconds. After this long the line is dead, as after the lid was closed */
const silence = 40_000;
/** However much happens, a page is drawn four times a second at most */
const pace = 250;

/** The live numbers of the gateway, connected again by itself when the line drops */
export function useLive(on = true): Live {
  const [live, setLive] = useState<Live>({ state: "connecting", usage: null });
  useEffect(() => {
    if (!on) return;
    const stop = new AbortController();
    let wait = 1000;
    let again: ReturnType<typeof setTimeout>;
    let drawing: ReturnType<typeof setTimeout> | undefined;
    let usage: LiveUsage | null = null;
    const draw = (state: Live["state"], reason?: string) => {
      clearTimeout(drawing);
      drawing = undefined;
      setLive({ state, usage, reason });
    };
    const connect = async () => {
      let reason = "";
      const line = new AbortController();
      let quiet = setTimeout(() => line.abort(), silence);
      const beat = () => {
        clearTimeout(quiet);
        quiet = setTimeout(() => line.abort(), silence);
      };
      let first = true;
      try {
        const answer = await send("GET", "/usage/live", undefined, { signal: AbortSignal.any([stop.signal, line.signal]) });
        await readEvents(
          answer,
          ({ event, data }) => {
            const body = JSON.parse(data);
            if (event === "end") reason = String(body.reason ?? "");
            if (event !== "usage") return;
            wait = 1000;
            usage = merge(usage, body);
            if (first) draw("live");
            else drawing ??= setTimeout(() => draw("live"), pace);
            first = false;
          },
          beat,
        );
      } catch (e) {
        reason ||= e instanceof ApiError ? e.code || String(e.status) : "";
        if (e instanceof ApiError && e.status === 404) reason = "not_found";
      } finally {
        clearTimeout(quiet);
        line.abort();
      }
      if (stop.signal.aborted) return;
      if (reason === "signed_out") return end(true);
      if (final.includes(reason)) return draw("stopped", reason);
      draw("again", reason);
      again = setTimeout(connect, wait);
      wait = Math.min(wait * 2, 30_000);
    };
    void connect();
    return () => {
      stop.abort();
      clearTimeout(again);
      clearTimeout(drawing);
    };
  }, [on]);
  return live;
}
