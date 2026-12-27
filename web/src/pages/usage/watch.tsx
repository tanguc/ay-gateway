import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { keeps, type Live, type LiveRequest, type LiveUsage } from "@/api/live";
import { useReadsNames } from "@/api/session";
import { useStats } from "@/api/usage";
import { seriesColors } from "@/components/ui/charts";
import { addDays, useNow, useTimes } from "@/lib/format";
import { Flow } from "./flow";
import { Lanes } from "./lanes";
import type { Chart } from "./logic";
import { busiest, lettersOf, own, settle } from "./requests";

export type Names = ReturnType<typeof busiest>;
/** The colour and letter of a model. index is 4 for all that have none of their own */
export type Ink = { color: string; letter: string; index: number };
export type Inks = { models: { name: string; ink: Ink }[]; of: (model?: string) => Ink };
export type WatchProps = { usage: LiveUsage; requests: LiveRequest[]; /** by the clock of the gateway, in whole seconds */ now: number; /** the time the line dropped, as text */ lost?: string; names: Names; inks: Inks };

type Props = { live: Live; usage: LiveUsage; requests: LiveRequest[]; chart: Chart; lost?: string };

/** One of the two charts of the requests of the last 5 minutes */
export function Watch({ live, usage, requests, chart, lost }: Props) {
  const now = useSecond(live.ahead, lost === undefined ? null : live.heard, requests.length > 0);
  const names = useNames(usage, requests);
  const inks = useInks(names.model);
  const named = useReadsNames();
  const shown = useMemo(() => requests.filter((r) => r.end > now - keeps), [requests, now]);
  const same = { usage, requests: shown, now, lost, names, inks };
  return chart === "flow" ? <Flow {...same} named={named} /> : <Lanes {...same} />;
}

/**
 * The time of the gateway in whole seconds. While `on` it draws once a second, a
 * little late: when an event has drawn that second already, there is nothing to do.
 */
function useSecond(ahead: number, stopped: number | null, on: boolean) {
  const [, draw] = useState(0);
  const read = () => Math.floor((stopped ?? Date.now() + ahead) / 1000) * 1000;
  const now = read();
  const drawn = useRef(now);
  useEffect(() => {
    drawn.current = now;
  }, [now]);
  useEffect(() => {
    if (!on || stopped !== null) return;
    let timer: ReturnType<typeof setTimeout>;
    const step = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      if (read() !== drawn.current) draw((n) => n + 1);
      timer = setTimeout(step, 1260 - ((((Date.now() + ahead) % 1000) + 1000) % 1000));
    };
    step();
    document.addEventListener("visibilitychange", step);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", step);
    };
  }, [on, stopped, ahead]);
  return now;
}

/** Keys, apps, accounts and models in an order that stays while the page is open */
function useNames(usage: LiveUsage, requests: LiveRequest[]): Names {
  const kept = useRef<Names>({ key: [], app: [], account: [], model: [] });
  return useMemo(() => {
    const now = busiest(usage, requests);
    const before = kept.current;
    kept.current = { key: settle(before.key, now.key), app: settle(before.app, now.app), account: settle(before.account, now.account), model: settle(before.model, now.model) };
    return kept.current;
  }, [usage, requests]);
}

/** The colours the models have on the other tabs: by their use in the last 30 days */
function useInks(today: string[]): Inks {
  const times = useTimes();
  const day = times.dayKey(useNow());
  const month = useStats({ group_by: "model", order: "tokens", from: addDays(day, -29), to: day, top: own }, { enabled: times.ready, fresh: 3_600_000 });
  const groups = month.data?.groups;
  const names = [...new Set([...(groups ?? []).map((g) => g.model ?? ""), ...today])].filter((id) => id && id[0] !== "(").slice(0, own);
  const id = names.join("\n");
  return useMemo(() => {
    const letters = lettersOf(names);
    const all = new Map(names.map((name, i) => [name, { color: seriesColors[i]!, letter: letters[i]!, index: i }]));
    const other = { color: seriesColors[own]!, letter: "·", index: own };
    return { models: [...all].map(([name, ink]) => ({ name, ink })), of: (model = "") => all.get(model) ?? other };
  }, [id]);
}

const small = "(max-width: 640px)";
/** Below 640 px there is room for less */
export function usePhone() {
  return useSyncExternalStore(
    (call) => {
      const media = matchMedia(small);
      media.addEventListener("change", call);
      return () => media.removeEventListener("change", call);
    },
    () => matchMedia(small).matches,
  );
}
