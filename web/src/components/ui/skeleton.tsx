import { cn } from "@/lib/cn";

/** A still grey bar. Widths as in the design: 28%, 180px */
export function Skeleton({ width = "100%", height = 12, className }: { width?: string | number; height?: number; className?: string }) {
  return <span className={cn("sk", className)} style={{ width, height }} aria-hidden="true" />;
}

const widths = ["28%", "36%", "24%", "32%"];

/** Rows of a card that is being read */
export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return Array.from({ length: rows }, (_, i) => (
    <div className="rowb" key={i}>
      <Skeleton width={widths[i % 4]} />
      <span className="grow" />
      <Skeleton width="22%" />
    </div>
  ));
}
