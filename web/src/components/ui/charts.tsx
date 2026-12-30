import { type PointerEvent, type ReactNode, useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { count } from "@/lib/format";

/** For parts of one bar, in this order. Orange stands for today and red for a fault, so neither is here */
export const seriesColors = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

/** A round number at or above the highest value, so the half line is round too */
export function niceTop(highest: number, least = 1) {
  if (!(highest > 0)) return least;
  const size = 10 ** Math.floor(Math.log10(highest));
  const step = [1, 2, 3, 4, 5, 6, 8, 10].find((n) => n * size >= highest)!;
  return Math.max(least, step * size);
}

type FrameProps = {
  top: number;
  format: (n: number) => string;
  height: number;
  /** names under the first, some middle and the last bucket */
  ticks?: string[];
  onLeave?: () => void;
  children: ReactNode;
};

function Frame({ top, format, height, ticks, onLeave, children }: FrameProps) {
  return (
    <>
      <div className="flex gap-2.5">
        <div className="num dim flex w-9 shrink-0 flex-col justify-between text-right text-[11px] leading-3" style={{ height }} aria-hidden="true">
          <span>{format(top)}</span>
          <span>{format(top / 2)}</span>
          <span>0</span>
        </div>
        <div className="ct" style={{ height }} onMouseLeave={onLeave}>
          {children}
        </div>
      </div>
      {ticks && (
        <div className="num dim mt-1.5 flex justify-between pl-[46px] text-[11px]" aria-hidden="true">
          {ticks.map((one) => (
            <span key={one}>{one}</span>
          ))}
        </div>
      )}
    </>
  );
}

export type Bucket = {
  key: string;
  /** read aloud and shown above on hover: "22 Dec: laptop 1.2M, bot 900k" */
  label: string;
  values: number[];
  onOpen?: () => void;
};

type BarProps = {
  buckets: Bucket[];
  ticks: string[];
  format?: (n: number) => string;
  height?: number;
  /** one colour per value */
  colors?: string[];
  /** what stands above the chart until a bucket is pointed at */
  title: ReactNode;
  legend?: ReactNode;
};

function useHover(tell?: (at: number | null) => void) {
  const [at, set] = useState<number | null>(null);
  const setAt = (i: number | null) => {
    set(i);
    tell?.(i);
  };
  return { at, over: (i: number) => ({ onMouseEnter: () => setAt(i), onFocus: () => setAt(i), onBlur: () => setAt(null) }), leave: () => setAt(null) };
}

function Heading({ children, legend, lead }: { children: ReactNode; legend?: ReactNode; lead?: ReactNode }) {
  return (
    <div className={cn("mb-2.5 flex flex-wrap justify-between gap-3", lead && "items-center justify-start gap-2.5")}>
      {lead}
      <span className="b">{children}</span>
      {legend && <span className="sm sec flex flex-wrap gap-x-3.5">{legend}</span>}
    </div>
  );
}

export type Hour = {
  key: string;
  today: number;
  yesterday: number;
  /** a sentence with both numbers: "From 14:00 to 15:00: 1.2M tokens today, 900k yesterday." */
  label: string;
};

type HourProps = { hours: Hour[]; /** the hour that runs, by its place */ now: number; format?: (n: number) => string; height?: number; title: ReactNode };

const middle = (i: number, of: number) => `${((i + 0.5) / of) * 100}%`;

/**
 * Today in orange in front of the outline of yesterday. The line below is orange
 * as far as today went, so an hour without use differs from one still to come.
 */
export function HourBars({ hours, now, format = count, height = 170, title }: HourProps) {
  const { at, over, leave } = useHover();
  const top = niceTop(Math.max(...hours.flatMap((h) => [h.today, h.yesterday])));
  // names of hours, without those that would run into "Now"
  const ticks = [0, 6, 12, 18, 23].filter((i) => Math.abs(i - now) > 2);
  return (
    <>
      <div className="mb-1 flex flex-wrap justify-between gap-x-3 gap-y-1">
        <span className="b">{title}</span>
        <span className="sm sec flex flex-wrap gap-x-3.5">
          <LegendItem color="var(--today)">Today</LegendItem>
          <LegendItem outline="var(--yesterday)">Yesterday, same hour</LegendItem>
        </span>
      </div>
      {/* two lines on a phone, so the chart stays where it is */}
      <p className="sec mb-2.5 phone:min-h-10">{hours[at ?? now]?.label}</p>
      <Frame top={top} format={format} height={height} onLeave={leave}>
        {hours.map((h, i) => (
          <button type="button" key={h.key} className={cn("hrb", i === now && "now", i > now && "next", at === i && "at")} aria-label={h.label} {...over(i)}>
            {h.yesterday > 0 && <span className="y" style={{ height: `${(h.yesterday / top) * 100}%` }} />}
            {h.today > 0 && <span className="d" style={{ height: `${(h.today / top) * 100}%` }} />}
          </button>
        ))}
      </Frame>
      <div className="num dim relative mt-1.5 ml-[46px] h-4 text-[11px]/4" aria-hidden="true">
        {ticks.map((i) => (
          <span key={i} className="absolute -translate-x-1/2" style={{ left: middle(i, hours.length) }}>
            {hours[i]?.key}
          </span>
        ))}
        <span className="b absolute -translate-x-1/2 text-foreground" style={{ left: middle(now, hours.length) }}>
          Now
        </span>
      </div>
    </>
  );
}

type StackProps = BarProps & {
  /** a button in front of the title that stays while a bucket is pointed at */
  lead?: ReactNode;
  /** the end of the axis, when it is not up to the values */
  top?: number;
  /** which bucket is pointed at, for a legend outside */
  onPoint?: (at: number | null) => void;
  /** a mouse was dragged from one bucket to another, the lower one first */
  onRange?: (from: number, to: number) => void;
  /** says what a drag covers so far */
  rangeName?: (from: number, to: number) => string;
};

type Drag = { from: number; to: number; box: DOMRect };

/** Dragging over buckets. A finger scrolls the page, so only a mouse or a pen does it; everyone else opens one bucket */
function useDrag(of: number, done?: (from: number, to: number) => void) {
  const [drag, setDrag] = useState<Drag | null>(null);
  useEffect(() => {
    if (!drag) return;
    const move = (e: globalThis.PointerEvent) => {
      const to = Math.max(0, Math.min(of - 1, Math.floor(((e.clientX - drag.box.left) / drag.box.width) * of)));
      if (to !== drag.to) setDrag({ ...drag, to });
    };
    const up = () => {
      setDrag(null);
      if (drag.from !== drag.to) done?.(Math.min(drag.from, drag.to), Math.max(drag.from, drag.to));
    };
    const stop = (e: Event) => (!(e instanceof KeyboardEvent) || e.key === "Escape") && setDrag(null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("keydown", stop);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("keydown", stop);
    };
  }, [drag, of, done]);
  const start = (i: number) => (e: PointerEvent<HTMLElement>) => {
    if (done && e.button === 0 && e.pointerType !== "touch") setDrag({ from: i, to: i, box: e.currentTarget.parentElement!.getBoundingClientRect() });
  };
  const range = drag && drag.from !== drag.to ? ([Math.min(drag.from, drag.to), Math.max(drag.from, drag.to)] as const) : null;
  return { range, start };
}

/** Parts of a whole on top of each other, the first at the bottom. A bucket with onOpen is a button that does something */
export function StackedBars({ buckets, ticks, format = count, height = 200, colors = seriesColors, title, legend, lead, top: fixed, onPoint, onRange, rangeName }: StackProps) {
  const { at, over, leave } = useHover(onPoint);
  const { range, start } = useDrag(buckets.length, onRange);
  const faded = (i: number) => (range ? i < range[0] || i > range[1] : at !== null && at !== i);
  const sum = (b: Bucket) => b.values.reduce((a, n) => a + n, 0);
  const top = fixed ?? niceTop(Math.max(...buckets.map(sum)));
  return (
    <>
      <Heading legend={legend} lead={lead}>
        {(range && rangeName?.(...range)) || (at !== null && buckets[at]?.label) || title}
      </Heading>
      <Frame top={top} format={format} height={height} ticks={ticks} onLeave={leave}>
        {buckets.map((b, i) => (
          <button
            type="button"
            key={b.key}
            className={cn("cbb", onRange ? "cursor-crosshair select-none" : !b.onOpen && "cursor-default", faded(i) && "opacity-45", range && !faded(i) && "bg-secondary")}
            aria-label={b.label}
            onClick={b.onOpen}
            onPointerDown={start(i)}
            {...over(i)}
          >
            {b.values.map((n, k) => (
              <span key={k} style={{ height: `${(n / top) * 100}%`, background: colors[k % colors.length] }} />
            ))}
          </button>
        ))}
      </Frame>
    </>
  );
}

/** A square of a colour with its name, or the outline of one */
export function LegendItem({ color, outline, children }: { color?: string; outline?: string; children: ReactNode }) {
  return (
    <span className="st">
      <span className="size-2 rounded-[2px]" style={{ background: color, boxShadow: outline && `inset 0 0 0 1px ${outline}` }} aria-hidden="true" />
      {children}
    </span>
  );
}

/** A bar as long as its part of the longest one */
export function Meter({ value, of }: { value: number; of: number }) {
  return (
    <span className="block h-2 grow rounded-[2px] bg-secondary" aria-hidden="true">
      <span className="block h-2 rounded-[2px] bg-foreground" style={{ width: `${of > 0 ? Math.min(100, (value / of) * 100) : 0}%` }} />
    </span>
  );
}

/** A small line without numbers. Gaps (null) stay gaps */
export function Sparkline({ values, width = 120, height = 28, label }: { values: (number | null)[]; width?: number; height?: number; label: string }) {
  const top = Math.max(1e-9, ...values.map((n) => n ?? 0));
  const dx = values.length > 1 ? width / (values.length - 1) : 0;
  let pen = "M";
  const path = values
    .map((n, i) => {
      if (n == null) {
        pen = "M";
        return "";
      }
      const point = `${pen}${(i * dx).toFixed(1)} ${(height - 1 - (n / top) * (height - 2)).toFixed(1)}`;
      pen = "L";
      return point;
    })
    .join("");
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={label} fill="none" className="max-w-full">
      <path d={path} stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
