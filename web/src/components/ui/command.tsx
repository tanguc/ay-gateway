import { commandOf } from "@/api/keys";
import { cn } from "@/lib/cn";

/** The command of a key, in one piece as long as it fits into a line */
export function Command({ of, className }: { of: string; className?: string }) {
  return <span className={cn("num inline-block max-w-full align-bottom text-foreground [overflow-wrap:anywhere]", className)}>{commandOf(of || "name")}</span>;
}
