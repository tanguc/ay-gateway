import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Shape, type Tone } from "./status";

type Props = {
  tone?: Tone;
  title?: ReactNode;
  children?: ReactNode;
  /** buttons on the right, below on a phone */
  action?: ReactNode;
  className?: string;
  role?: "alert" | "status";
  /** on the page itself, not inside a card or dialog */
  onPage?: boolean;
};

/** Say what stops, then what stays */
export function Note({ tone, title, children, action, className, role, onPage }: Props) {
  const plain = !tone && !title && !action;
  return (
    <div className={cn("note", action && "flex-wrap items-center", onPage && "bg-card", className)} role={role}>
      {tone && <Shape tone={tone} />}
      {plain ? (
        children
      ) : (
        <div className={cn("min-w-0", action ? "flex-[1_1_300px]" : "grow")}>
          {title && <p className="b">{title}</p>}
          {children && <div className={title ? "sec" : undefined}>{children}</div>}
        </div>
      )}
      {action}
    </div>
  );
}
