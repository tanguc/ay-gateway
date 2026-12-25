import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Icon, type IconName } from "../icon";

// A status is always a shape and a word. The tone picks both shape and colour.
const drawn: Record<string, { icon: IconName; color: string; width?: number }> = {
  out: { icon: "tri", color: "text-destructive" },
  soon: { icon: "clock", color: "text-warning" },
  paused: { icon: "pause", color: "text-secondary-foreground", width: 2 },
  look: { icon: "open", color: "text-warning" },
};

export type Tone =
  /** works */
  | "ok"
  /** getting low */
  | "low"
  /** limit reached, running out */
  | "full"
  /** signed out, failed, refused */
  | "out"
  /** ends soon */
  | "soon"
  | "paused"
  /** look at this */
  | "look";

export function Shape({ tone }: { tone: Tone }) {
  const one = drawn[tone];
  if (one) return <Icon name={one.icon} size={14} width={one.width} className={one.color} />;
  if (tone === "ok") return <Dot className="fill-success" round />;
  return <Dot className={tone === "low" ? "fill-warning" : "fill-primary"} />;
}

function Dot({ className, round }: { className: string; round?: boolean }) {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className={className}>
      {round ? <circle cx="5" cy="5" r="4" /> : <rect x="1" y="1" width="8" height="8" rx="1.5" />}
    </svg>
  );
}

export function Status({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cn("st", className)}>
      <Shape tone={tone} />
      <span>{children}</span>
    </span>
  );
}

export function Tag({ icon, children, className }: { icon?: IconName; children: ReactNode; className?: string }) {
  return (
    <span className={cn("tag", className)}>
      {icon && <Icon name={icon} size={12} />}
      {children}
    </span>
  );
}
