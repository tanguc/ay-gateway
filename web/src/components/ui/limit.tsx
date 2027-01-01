import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { percent, useSecond, useTimes } from "@/lib/format";

/** White from 25% on, amber below, orange below 10% */
export function tone(left: number): "w" | "a" | "o" {
  return left < 10 ? "o" : left < 25 ? "a" : "w";
}

/** How many of the blocks are full. One as long as something is left */
export function blocks(left: number, of = 8) {
  return left <= 0 ? 0 : Math.max(1, Math.min(of, Math.round((left / 100) * of)));
}

/** What is left, in 8 blocks. Decoration: put the number next to it, or use Left */
export function LimitBar({ left, of = 8, className }: { left: number; of?: number; className?: string }) {
  const full = blocks(left, of);
  return (
    <span className={cn("bl", tone(left), className)} aria-hidden="true">
      {Array.from({ length: of }, (_, i) => (
        <i key={i} className={i < full ? "f" : undefined} />
      ))}
    </span>
  );
}

/** The number over its blocks. `left` in percent, null when there is no limit */
export function Left({ left, children, none = "No limit" }: { left: number | null | undefined; children?: ReactNode; none?: string }) {
  if (left == null) return <span className="dim">{none}</span>;
  return (
    <>
      <span className={cn("num", left < 10 && "low b")}>{percent(left)}</span>
      {children && <span className="sm dim"> {children}</span>}
      <LimitBar left={left} />
    </>
  );
}

/** How old a limit is: the provider says it with an answer, and it can be long since the last one */
export function Seen({ at }: { at?: string }) {
  const now = useSecond();
  const times = useTimes();
  if (!at) return null;
  const s = Math.floor((now.getTime() - Date.parse(at)) / 1000);
  return <span className="seen sm dim block tabular-nums">seen {s < 1 ? "now" : s < 60 ? `${s} s ago` : times.ago(at, now)}</span>;
}
