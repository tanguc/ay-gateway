import type { Times } from "@/lib/format";

// GET /usage/limits. A value is noted when it changed, so between two of them
// the earlier one still holds, until its limit starts again

export type LimitLine = { account: string; account_name: string; provider: string; window: string; points: [at: number, used: number, resets: number][] };
export type LimitHistory = { limits: LimitLine[]; recording: boolean; unreadable: string[] };

export const windows = { week: ["7d", "week", "weekly", "seven_day"], "5h": ["5h", "five_hour"] };

/** When a day of the gateway begins, in seconds */
export function dayStart(day: string, times: Times) {
  const want = Date.parse(`${day}T00:00:00Z`);
  let at = want;
  // twice, for a day on which the clock changes
  for (let i = 0; i < 2; i++) at += want - Date.parse(`${times.dayKey(at)}T${times.clock(at)}:00Z`);
  return at / 1000;
}

const usedAt = (point: LimitLine["points"][number], at: number) => (point[2] && point[2] <= at ? 0 : point[1]);

/** The highest of each day in percent, null before the first value. starts has one more than days, the end */
export function daily(points: LimitLine["points"], starts: number[]): (number | null)[] {
  let i = 0;
  let last: LimitLine["points"][number] | undefined;
  return starts.slice(0, -1).map((start, d) => {
    while (i < points.length && points[i]![0] < start) last = points[i++];
    let high: number | null = last ? usedAt(last, start) : null;
    while (i < points.length && points[i]![0] < starts[d + 1]!) {
      last = points[i++]!;
      high = Math.max(high ?? 0, last[1]);
    }
    return high === null ? null : Math.min(100, high);
  });
}

export function usedNow(points: LimitLine["points"], now: Date) {
  const last = points.at(-1);
  return last ? Math.min(100, usedAt(last, now.getTime() / 1000)) : null;
}

/** "Full on 6 days", "Over 90% on 1 day", "Never close" */
export function howClose(days: (number | null)[]) {
  const on = (least: number) => days.filter((v) => v !== null && v >= least).length;
  const say = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
  return on(100) ? `Full on ${say(on(100))}` : on(90) ? `Over 90% on ${say(on(90))}` : "Never close";
}
