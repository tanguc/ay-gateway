import { useSearchParams } from "wouter";
import { useReadsNames } from "@/api/session";
import { type UsageGroup, type UsageStats, useStats } from "@/api/usage";
import { TextButton } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StackedBars } from "@/components/ui/charts";
import { Segmented } from "@/components/ui/choice";
import { Loaded, State } from "@/components/ui/states";
import { type Column, Table } from "@/components/ui/table";
import { addDays, count, dayName, plural, useNow, useTimes } from "@/lib/format";
import { byWords, type Change, dims, hours, hoursADay, idOf, namesOf, secondsADay, ticksOf, type View } from "./logic";
import { PeriodPick } from "./period";

/** How long keys and accounts were at work, as far as the starts of requests tell */
export function WorkingTime({ view, change }: { view: View; change: Change }) {
  const times = useTimes();
  const today = times.dayKey(useNow());
  const named = useReadsNames();
  const by = named && view.by === "account" ? "account" : "key";
  // groups times days has a limit in the gateway
  const top = Math.min(200, Math.floor(9000 / view.days) - 2);
  const query = useStats(
    { group_by: dims[by], activity: 1, bucket: "day", from: addDays(today || "2026-01-01", 1 - view.days), to: today, order: "requests", top },
    { enabled: times.ready, every: 300_000 },
  );
  return (
    <>
      <div className="flt">
        <PeriodPick value={String(view.days)} change={change} />
        <span className="hm grow" />
        {named && (
          <Segmented
            label="Count by"
            value={by}
            items={[
              { value: "key", label: "Key" },
              { value: "account", label: "Account" },
            ]}
            onChange={(to) => change({ by: to === "key" ? "" : to, who: "" })}
          />
        )}
      </div>
      <Card label="Working time">
        <Loaded what="Working time" query={query}>
          {(stats) => <Work stats={stats} by={by} days={view.days} change={change} />}
        </Loaded>
      </Card>
    </>
  );
}

const about = (seconds = 0, sessions = 0) => {
  const h = hours(seconds);
  return `about ${h} ${h === "1" ? "hour" : "hours"} in ${plural(sessions, "session")}`;
};

function Work({ stats, by, days, change }: { stats: UsageStats; by: "key" | "account"; days: number; change: Change }) {
  const [query] = useSearchParams();
  const names = namesOf(stats.groups, by);
  const rows = stats.groups.filter((g) => (g.working_seconds ?? 0) > 0 && idOf(g, by) !== "(other)").sort((a, b) => b.working_seconds! - a.working_seconds!);
  const picked = rows.find((g) => idOf(g, by) === query.get("who")) ?? rows[0];
  if (!picked) {
    return (
      <State icon="clock" title="No working time yet">
        No request came in this period.
      </State>
    );
  }
  const seconds = picked.series?.working_seconds ?? [];
  const buckets = stats.buckets ?? [];
  const highest = Math.max(0, ...seconds);
  const columns: Column<UsageGroup>[] = [
    {
      id: "name",
      head: byWords[by],
      width: 34,
      sort: (g) => names.get(idOf(g, by)) ?? idOf(g, by),
      cell: (g) => (
        <TextButton className="text-left [overflow-wrap:anywhere]" aria-pressed={g === picked} onClick={() => change({ who: idOf(g, by) })}>
          {names.get(idOf(g, by))}
        </TextButton>
      ),
    },
    { id: "hours", head: "Hours", right: true, sort: (g) => g.working_seconds ?? 0, cell: (g) => hours(g.working_seconds ?? 0) },
    { id: "sessions", head: "Sessions", right: true, sort: (g) => g.sessions ?? 0, cell: (g) => count(g.sessions) },
    { id: "day", head: "Hours a day, when used", right: true, wide: true, sort: secondsADay, cell: hoursADay },
  ];
  return (
    <>
      <div className="ch">
        <h2 className="grow [overflow-wrap:anywhere]">{names.get(idOf(picked, by))}</h2>
      </div>
      <div className="px-card pt-1 pb-4">
        <StackedBars
          height={160}
          title={`${about(picked.working_seconds, picked.sessions).replace("a", "A")}, ${days === 1 ? "today" : `last ${days} days`}`}
          buckets={buckets.map((day, i) => ({
            key: day,
            values: [seconds[i] ?? 0],
            label: `${dayName(day)}, ${about(seconds[i], picked.series?.sessions?.[i])}`,
          }))}
          ticks={ticksOf(buckets.map((b) => dayName(b)), 3)}
          top={highest > 12 * 3600 ? 24 * 3600 : 12 * 3600}
          format={(n) => `${n / 3600}h`}
          colors={["var(--chart-1)"]}
        />
      </div>
      <Table className="wt" label="Working time" tall rows={rows} rowKey={(g) => idOf(g, by)} columns={columns} />
      <p className="sm sec border-t border-border px-card py-3">
        {rows.length > 1 && `Click ${/^[aeiou]/i.test(byWords[by]) ? "an" : "a"} ${byWords[by].toLowerCase()} to see its days above. `}
        All hours are about right, not exact: only the start of each request counts. After more than 30 minutes without a request, a new session starts.
        {stats.rest && ` ${plural(stats.rest.groups, `more ${byWords[by].toLowerCase()} is`, `more ${byWords[by].toLowerCase()}s are`)} not shown, those with the fewest requests.`}
      </p>
    </>
  );
}
