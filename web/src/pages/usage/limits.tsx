import { useQuery } from "@tanstack/react-query";
import { memo, useMemo, useState } from "react";
import { useAccounts } from "@/api/accounts";
import { api, often } from "@/api/client";
import { useCan } from "@/api/session";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Segmented } from "@/components/ui/choice";
import { Loaded, State } from "@/components/ui/states";
import { addDays, count, dayName, percent, plural, useNow, useTimes } from "@/lib/format";
import { provider } from "@/lib/words";
import { daily, dayStart, howClose, type LimitHistory, type LimitLine, usedNow, windows } from "./limits-logic";

const days = 35;
const most = 50;

export const limitsQuery = (from: string) => ({
  queryKey: ["usage", "limits", from],
  queryFn: ({ signal }: { signal: AbortSignal }) => api.get<LimitHistory>("/usage/limits", { query: { from }, signal }),
});

/** How full each limit got, day by day */
export function Limits() {
  const [window, setWindow] = useState<keyof typeof windows>("week");
  const times = useTimes();
  const today = times.dayKey(useNow());
  const from = today && addDays(today, 1 - days);
  const history = useQuery({
    ...limitsQuery(from),
    enabled: times.ready,
    refetchInterval: often,
  });
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <p className="sec flex-[1_1_320px]">How full each limit got on each of the last 35 days. Yellow is over 75%, orange 90% and more.</p>
        <Segmented
          label="Limit"
          value={window}
          items={[
            { value: "week", label: "Week" },
            { value: "5h", label: "5 hours" },
          ]}
          onChange={setWindow}
        />
      </div>
      <Card label="Limits">
        <Loaded what="The limits" query={history}>
          {(data) => <Lines data={data} window={window} today={today} />}
        </Loaded>
      </Card>
      <p className="sec">Copilot and your own provider keys send no limits, so they have no history here.</p>
    </>
  );
}

function Lines({ data, window, today }: { data: LimitHistory; window: keyof typeof windows; today: string }) {
  const [all, setAll] = useState(false);
  const can = useCan();
  const times = useTimes();
  const now = useNow();
  const accounts = useAccounts(can("accounts"));
  const names = useMemo(() => Array.from({ length: days }, (_, i) => addDays(today, i + 1 - days)), [today]);
  const starts = useMemo(() => [...names, addDays(today, 1)].map((day) => dayStart(day, times)), [names, today, times.zone]);
  const plans = new Map(accounts.data?.map((a) => [a.id, a.plan]));
  const lines = useMemo(
    () => data.limits.filter((one) => windows[window].includes(one.window) && one.points.length).sort((a, b) => (usedNow(b.points, now) ?? 0) - (usedNow(a.points, now) ?? 0)),
    [data, window],
  );
  if (!lines.length) {
    return (
      <State icon="clock" title="No limits noted yet">
        {data.recording === false
          ? "The gateway does not note limits right now, because the access rules are not running."
          : "The gateway learns a limit from the answers of a provider. The first one shows here."}
      </State>
    );
  }
  return (
    <>
      {(all ? lines : lines.slice(0, most)).map((line, i) => (
        // an account comes without its id to a role that does not see accounts
        <Line key={line.account || i} line={line} plan={plans.get(line.account)} names={names} starts={starts} now={usedNow(line.points, now) ?? 0} />
      ))}
      <div className="lr border-t-0! pt-1.5! pb-2.5!" aria-hidden="true">
        <div className="lh hm" />
        <div className="num dim flex flex-1 justify-between text-[11px]">
          <span>{dayName(names[0]!)}</span>
          <span>{dayName(names[13]!)}</span>
          <span>{dayName(today)}</span>
        </div>
        <div className="lt hm" />
      </div>
      {lines.length > most && !all && (
        <div className="px-card pb-4">
          <Button small onClick={() => setAll(true)}>
            Show all {count(lines.length)}
          </Button>
        </div>
      )}
      {!!data.unreadable?.length && <p className="sm warn px-card pb-3">{plural(data.unreadable.length, "day")} could not be read from the disk.</p>}
    </>
  );
}

const color = (used: number) => (used >= 90 ? "var(--primary)" : used > 75 ? "var(--warning)" : "var(--chart-1)");
const tone = (used: number) => (used >= 90 ? "low b" : used > 75 ? "warn b" : "b");

type LineProps = { line: LimitLine; plan?: string; names: string[]; starts: number[]; now: number };

// 35 bars each, so a line is drawn again only when it changed
const Line = memo(function Line({ line, plan, names, starts, now }: LineProps) {
  const [at, setAt] = useState<number | null>(null);
  const highs = useMemo(() => daily(line.points, starts), [line, starts]);
  const used = at === null ? now : highs[at]!;
  const name = line.account_name || (line.account ? "Account not known" : "An account");
  return (
    <div className="lr">
      <div className="lh">
        <span className="b">{name}</span>
        <br />
        <span className="sm sec">
          {provider(line.provider)}
          {plan && `, ${plan}`}
        </span>
      </div>
      <div className="lb1" role="img" aria-label={`${name}, now ${percent(now)} used. ${howClose(highs)}`} onMouseLeave={() => setAt(null)}>
        {highs.map((high, i) => (
          <span key={names[i]} className="ld" onMouseEnter={() => setAt(i)}>
            {high !== null && <span style={{ height: `${Math.max(2, high)}%`, background: color(high), opacity: at === null || at === i ? 1 : 0.45 }} />}
          </span>
        ))}
      </div>
      <div className="lt">
        <span className={used === null ? "b" : tone(used)}>
          {at === null ? "Now" : `${dayName(names[at]!)},`} {used === null ? "nothing noted" : `${percent(used)} used`}
        </span>
        <br />
        <span className="sm sec">{howClose(highs)}</span>
      </div>
    </div>
  );
});
