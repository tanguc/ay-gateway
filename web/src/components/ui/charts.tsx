import { type ReactNode, useState } from "react";
import { cn } from "@/lib/cn";
import { count } from "@/lib/format";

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
  ticks: string[];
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
      <div className="num dim mt-1.5 flex justify-between pl-[46px] text-[11px]" aria-hidden="true">
        {ticks.map((one) => (
          <span key={one}>{one}</span>
        ))}
      </div>
    </>
  );
}

export type Bucket = {
  key: string;
  /** read aloud and shown above on hover: "14:00 to 15:00: 1.2M tokens, 900k yesterday" */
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

/** One value in front of another, like today before yesterday. values: [front, back] */
export function CompareBars({ buckets, ticks, format = count, height = 170, colors = ["var(--chart-1)", "var(--chart-3)"], title, legend }: BarProps) {
  const { at, over, leave } = useHover();
  const top = niceTop(Math.max(...buckets.flatMap((b) => b.values)));
  return (
    <>
      <Heading legend={legend}>{at === null ? title : buckets[at]?.label}</Heading>
      <Frame top={top} format={format} height={height} ticks={ticks} onLeave={leave}>
        {buckets.map((b, i) => (
          <button
            type="button"
            key={b.key}
            className={cn("relative h-full min-w-0 flex-1 cursor-default", at === i && "bg-foreground/10")}
            aria-label={b.label}
            onClick={b.onOpen}
            {...over(i)}
          >
            <Bar value={b.values[1] ?? 0} top={top} color={colors[1]!} side="12%" />
            <Bar value={b.values[0] ?? 0} top={top} color={colors[0]!} side="28%" />
          </button>
        ))}
      </Frame>
    </>
  );
}

function Bar({ value, top, color, side }: { value: number; top: number; color: string; side: string }) {
  if (!(value > 0)) return null;
  // one pixel at least, so a small number doesn't read as none
  return (
    <span
      className="absolute bottom-0 min-h-px rounded-t-[2px]"
      style={{ left: side, right: side, height: `${(value / top) * 100}%`, background: color }}
    />
  );
}

type StackProps = BarProps & {
  /** a button in front of the title that stays while a bucket is pointed at */
  lead?: ReactNode;
  /** the end of the axis, when it is not up to the values */
  top?: number;
  /** which bucket is pointed at, for a legend outside */
  onPoint?: (at: number | null) => void;
};

/** Parts of a whole on top of each other, the first at the bottom. A bucket with onOpen is a button that does something */
export function StackedBars({ buckets, ticks, format = count, height = 200, colors = seriesColors, title, legend, lead, top: fixed, onPoint }: StackProps) {
  const { at, over, leave } = useHover(onPoint);
  const sum = (b: Bucket) => b.values.reduce((a, n) => a + n, 0);
  const top = fixed ?? niceTop(Math.max(...buckets.map(sum)));
  return (
    <>
      <Heading legend={legend} lead={lead}>
        {(at !== null && buckets[at]?.label) || title}
      </Heading>
      <Frame top={top} format={format} height={height} ticks={ticks} onLeave={leave}>
        {buckets.map((b, i) => (
          <button
            type="button"
            key={b.key}
            className={cn("cbb", !b.onOpen && "cursor-default", at !== null && at !== i && "opacity-45")}
            aria-label={b.label}
            onClick={b.onOpen}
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

/** A square of a colour with its name */
export function LegendItem({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span className="st">
      <span className="size-2 rounded-[2px]" style={{ background: color }} aria-hidden="true" />
      {children}
    </span>
  );
}

/** One bar cut into parts, like apps by tokens */
export function SplitBar({ parts }: { parts: { name: string; value: number; color?: string }[] }) {
  return (
    <div className="flex h-2 gap-0.5" aria-hidden="true">
      {parts.map((one, i) => (
        <span key={one.name} className="min-w-0.5 rounded-[2px]" style={{ flex: `${one.value} 1 0`, background: one.color ?? seriesColors[i % 5] }} />
      ))}
    </div>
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
