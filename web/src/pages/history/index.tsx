import { useMemo, useState } from "react";
import { useKeys } from "@/api/keys";
import { useCan } from "@/api/session";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Segmented } from "@/components/ui/choice";
import { Select } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { Empty, Loaded } from "@/components/ui/states";
import { cn } from "@/lib/cn";
import { addDays, count, plural, type Times, useNow, useTimes } from "@/lib/format";
import { toast } from "@/lib/toast";
import { Page } from "@/shell/page";
import type { Warm } from "@/routes";
import { historyQuery, most, useHistory } from "./data";
import { csv, detailOf, type Line, linesOf, through, type Topic } from "./words";

const topics: { value: Topic | "all"; label: string }[] = [
  { value: "all", label: "Everything" },
  { value: "keys", label: "Keys" },
  { value: "accounts", label: "Accounts" },
  { value: "people", label: "People" },
  { value: "rules", label: "Rules" },
];

// rows at once
const step = 150;

export const warm: Warm = (client) => void client.prefetchQuery(historyQuery);

export default function HistoryPage() {
  const times = useTimes();
  const query = useHistory();
  const [topic, setTopic] = useState<Topic | "all">("all");
  const [who, setWho] = useState("");
  const [open, setOpen] = useState("");
  const [upTo, setUpTo] = useState(step);

  // says what keys without a name are called
  const keys = useKeys(useCan()("keys"));
  const lines = useMemo(() => linesOf(query.data?.entries ?? []), [query.data, keys.data]);
  const people = useMemo(() => [...new Set(lines.map(nameOf))].sort((a, b) => a.localeCompare(b, "en")), [lines]);
  const shown = lines.filter((one) => (topic === "all" || one.topic === topic) && (!who || nameOf(one) === who));

  const save = () => {
    const rows = shown.map((one) => [one.time, one.who, one.text, detailOf(one.detail), through(one.front), one.bad || "Done", String(one.times)]);
    const name = `history-${times.dayKey()}.csv`;
    download(name, csv([["Time", "Who", "What", "More", "Where", "Result", "Times"], ...rows]));
    toast(`Saved ${name}`);
  };

  return (
    <Page
      title="History"
      sub="Who changed what. Nobody can edit it. It keeps the newest, up to 10 MB."
      actions={
        shown.length > 0 && (
          <span className="hm">
            <Button onClick={save}>Save as a file</Button>
          </span>
        )
      }
    >
      <div className="flt">
        <Segmented label="About" value={topic} items={topics} onChange={setTopic} />
        <span className="hm grow" />
        <label className="block min-w-0">
          <span className="vh">Who</span>
          <Select value={who} onChange={setWho} options={[{ value: "", label: "Everybody" }, ...people.map((name) => ({ value: name, label: name }))]} />
        </label>
      </div>
      <Loaded what="The history" query={query} loading={<LoadingDay />}>
        {(data) => (
          <>
            {data.missed > 0 && (
              <Note tone="look" onPage title={`${plural(data.missed, "change is", "changes are")} missing here`}>
                The gateway made them, but could not write them down. Its log says why.
              </Note>
            )}
            {!data.enabled ? (
              <Card>
                <Empty icon="hist" title="The gateway keeps no history">
                  {data.warning ?? "It could not open the file for it. Its log says why."}
                </Empty>
              </Card>
            ) : shown.length ? (
              <>
                <Days lines={shown.slice(0, upTo)} times={times} open={open} onOpen={setOpen} />
                {shown.length > upTo && (
                  <div>
                    <Button onClick={() => setUpTo(upTo + step)}>Show {count(Math.min(step, shown.length - upTo))} more</Button>
                  </div>
                )}
              </>
            ) : (
              <Card pad className="py-8">
                <h2>Nothing here</h2>
                <p className="sec">{lines.length ? "Nobody changed anything that matches." : "Nobody changed anything yet."}</p>
              </Card>
            )}
            {data.entries.length >= most && <p className="sm dim">These are the newest {count(most)}. The file on the gateway has more.</p>}
          </>
        )}
      </Loaded>
    </Page>
  );
}

const nameOf = (line: Line) => line.person || line.who.replace(/, with AI$/, "");

function LoadingDay() {
  return (
    <Card>
      <div className="flex flex-col gap-4 p-[18px]">
        {["42%", "58%", "36%", "50%"].map((width) => (
          <span key={width} className="sk" style={{ width, height: 12 }} aria-hidden="true" />
        ))}
      </div>
    </Card>
  );
}

function Days({ lines, times, open, onOpen }: { lines: Line[]; times: Times; open: string; onOpen: (id: string) => void }) {
  const today = times.dayKey(useNow());
  const days = new Map<string, Line[]>();
  for (const one of lines) {
    const day = times.dayKey(one.time);
    if (!days.has(day)) days.set(day, []);
    days.get(day)!.push(one);
  }
  const title = (day: string, at: string) => {
    const date = `${times.longDate(at)}${day.slice(0, 4) === today.slice(0, 4) ? "" : ` ${day.slice(0, 4)}`}`;
    return day === today ? `Today, ${date}` : day === addDays(today, -1) ? `Yesterday, ${date}` : date;
  };
  return [...days].map(([day, some]) => (
    <section className="card" key={day} aria-label={title(day, some[0]!.time)}>
      <h2 className="day">{title(day, some[0]!.time)}</h2>
      {some.map((one) => (
        <Entry key={one.id} line={one} times={times} open={open === one.id} onFlip={() => onOpen(open === one.id ? "" : one.id)} />
      ))}
    </section>
  ));
}

function Entry({ line, times, open, onFlip }: { line: Line; times: Times; open: boolean; onFlip: () => void }) {
  const more = detailOf(line.detail);
  return (
    <>
      <button type="button" className="hsr" aria-expanded={open} onClick={onFlip}>
        <span className="num dim">{times.clock(line.time)}</span>
        <span className="b hm truncate" title={line.who}>
          {line.who}
        </span>
        <span className="tx min-w-0 [overflow-wrap:anywhere]">
          <span className="mo b !inline">{line.who} </span>
          {line.text}
          {line.times > 1 && `, ${count(line.times)} times`}
        </span>
        <span className={cn(line.bad ? "bad sm b" : "sm sec")}>{line.bad || (open ? "Close" : "Show")}</span>
      </button>
      {open && (
        <div className="ba">
          <div>
            <p className="sm dim">Where</p>
            <p>{through(line.front)}</p>
          </div>
          <div>
            <p className="sm dim">What the gateway wrote down</p>
            <p className="[overflow-wrap:anywhere]">{more || line.target || "Nothing more"}</p>
          </div>
          <p className="sm dim col-span-full [overflow-wrap:anywhere]">
            {times.full(line.time)}, <span className="num">{`${line.method} ${line.route}`}</span>
          </p>
        </div>
      )}
    </>
  );
}

function download(name: string, text: string) {
  const at = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const link = document.createElement("a");
  link.href = at;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(at), 10_000);
}
