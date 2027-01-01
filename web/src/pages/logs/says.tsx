import { useState } from "react";
import { useCan } from "@/api/session";
import { Button, ButtonLink, TextLink } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { Empty, Loaded } from "@/components/ui/states";
import { Shape } from "@/components/ui/status";
import { useTimes } from "@/lib/format";
import { useReading } from "@/lib/reading";
import { type Level, type Message, useMessages } from "./data";
import { timeOf } from "./time";

const levels = [
  { value: "info" as const, label: "Everything" },
  { value: "warning" as const, label: "Warnings" },
  { value: "error" as const, label: "Errors" },
];
const none: Message[] = [];
const nothing = { info: "Nothing yet", warning: "No warnings and no errors", error: "No errors" };

/** The gateway's own messages */
export function Says() {
  const can = useCan();
  const [level, setLevel] = useState<Level>("info");
  const log = useMessages(level);
  const rows = useReading(log.data?.rows ?? none, (one) => one.id, level);
  return (
    <>
      <div className="flt">
        <Segmented label="How bad" value={level} items={levels} onChange={setLevel} />
      </div>
      <section className="card" aria-label="What the gateway says">
        <Loaded what="The log" query={log}>
          {({ to_file }) => {
            if (!to_file) {
              return (
                <Empty icon="log" title="The gateway keeps no log" action={can("settings", "change") && <ButtonLink to="/settings#logs">Open Settings</ButtonLink>}>
                  Its messages only go to the window or the service it runs in. When it writes them to a file, they are here too.
                </Empty>
              );
            }
            if (!rows.length) return <Empty icon="check" title={nothing[level]} />;
            return (
              <>
                {rows.map((one) => (
                  <Line key={one.id} one={one} />
                ))}
                {log.hasNextPage && (
                  <div className="flex justify-end border-t border-border px-card py-3">
                    <Button small busy={log.isFetchingNextPage} onClick={() => void log.fetchNextPage()}>
                      Show older
                    </Button>
                  </div>
                )}
              </>
            );
          }}
        </Loaded>
      </section>
    </>
  );
}

function Line({ one }: { one: Message }) {
  const times = useTimes();
  return (
    <div className="rowb items-start first:border-t-0">
      <span className="num dim w-[64px] shrink-0">{timeOf(one.time, times.dayKey())}</span>
      <span className="mt-[3px] w-[18px] shrink-0">
        {one.level !== "info" && (
          <>
            <Shape tone={one.level === "error" ? "out" : "look"} />
            <span className="vh">{one.level === "error" ? "Error" : "Warning"}</span>
          </>
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="[overflow-wrap:anywhere] whitespace-pre-wrap">{one.text}</p>
        {(one.source || one.request) && (
          <p className="sm dim">
            {one.source}
            {one.source && one.request && ", "}
            {one.request && (
              <TextLink to={`/logs?request=${encodeURIComponent(one.request)}`} className="font-normal underline">
                request {one.request}
              </TextLink>
            )}
          </p>
        )}
      </div>
    </div>
  );
}
