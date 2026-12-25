import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

type Props = Omit<ComponentProps<"section">, "title"> & {
  title?: ReactNode;
  /** right of the title */
  action?: ReactNode;
  /** space on all sides, for a card without rows or a table */
  pad?: boolean;
  /** says what the card is when it has no title */
  label?: string;
};

export function Card({ title, action, pad, label, className, children, ...rest }: Props) {
  return (
    <section className={cn("card", pad && "pad", className)} aria-label={label ?? (typeof title === "string" ? title : undefined)} {...rest}>
      {title && (
        <div className={pad ? "mb-3 flex items-center gap-3" : "ch"}>
          <h2 className="grow">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/** A line of a card, with a rule above */
export function Row({ className, ...rest }: ComponentProps<"div">) {
  return <div className={cn("rowb", className)} {...rest} />;
}

/** Name and value pairs in columns: Gateway, Right now */
export function Facts({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn("flex flex-wrap gap-x-6 gap-y-3.5", className)}>{children}</dl>;
}

export function Fact({ name, children, note, className }: { name: string; children: ReactNode; note?: ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0 flex-[1_1_150px]", className)}>
      <dt className="sm dim">{name}</dt>
      <dd className="b">{children}</dd>
      {note && <dd className="sm sec">{note}</dd>}
    </div>
  );
}

/** A big number that can be picked, in a row of up to four: <Metrics><Metric/></Metrics> */
export function Metrics({ children }: { children: ReactNode }) {
  return <div className="mts">{children}</div>;
}

export function Metric(props: { name: string; value: string; note?: ReactNode; tone?: "bad"; on: boolean; onPick: () => void }) {
  return (
    <button type="button" className="mt" aria-pressed={props.on} onClick={props.onPick}>
      <span className="sec">{props.name}</span>
      <span className={cn("v", props.tone)}>{props.value}</span>
      <span className="sm dim">{props.note}</span>
    </button>
  );
}
