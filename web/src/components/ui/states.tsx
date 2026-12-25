import { type ReactNode, useEffect, useState } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { isCode, say } from "@/api/errors";
import { useNow, useTimes } from "@/lib/format";
import { cn } from "@/lib/cn";
import { Icon, type IconName } from "../icon";
import { Button } from "./button";
import { Note } from "./note";
import { SkeletonRows } from "./skeleton";

type StateProps = { icon: IconName; title: string; children?: ReactNode; action?: ReactNode; className?: string; tone?: "bad" | "warn" };

/** What stands where a list or a card has nothing to show. The "States" screen of the design */
export function State({ icon, title, children, action, className, tone }: StateProps) {
  return (
    <div className={cn("pad flex flex-col items-start justify-center gap-1 py-9", className)}>
      <Icon name={icon} size={20} className={tone ?? "sec"} />
      <h2 className="mt-1.5">{title}</h2>
      {children && <div className="sec mb-3">{children}</div>}
      {action}
    </div>
  );
}

/** Nothing there yet: say what to do first */
export const Empty = (props: Omit<StateProps, "tone">) => <State {...props} />;

/** The filter hides everything. Keep the filter in view above it */
export function NothingFound({ what, children, onClear }: { what?: string; children?: ReactNode; onClear: () => void }) {
  return (
    <State icon="find" title={what ? `Nothing matches “${what}”` : "Nothing matches"} action={<Button onClick={onClear}>Clear the filters</Button>}>
      {children}
    </State>
  );
}

/** Says who can. `what` as in "Only owners change people" */
export function NotAllowed({ what = "Your role does not allow this", children }: { what?: string; children?: ReactNode }) {
  return (
    <State icon="shield" title={what}>
      {children ?? "An owner can do it, or give you the right."}
    </State>
  );
}

/** One part failed, the rest of the page stays */
export function Failed({ what, error, onRetry }: { what: string; error?: unknown; onRetry?: () => void }) {
  if (isCode(error, "no_right")) return <NotAllowed />;
  const gone = isCode(error, "unreachable");
  return (
    <State
      icon="tri"
      tone="bad"
      title={gone ? "The gateway does not answer" : `${what} could not be read`}
      action={onRetry && <Button onClick={onRetry}>{gone ? "Try now" : "Try again"}</Button>}
    >
      {gone ? "It is asked again every 10 seconds." : say(error)}
    </State>
  );
}

/** true after half a second: a fast answer shows no skeleton */
export function useSlow(waiting: boolean, after = 500) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!waiting) return setSlow(false);
    const timer = setTimeout(() => setSlow(true), after);
    return () => clearTimeout(timer);
  }, [waiting, after]);
  return waiting && slow;
}

type LoadedProps<T> = {
  /** "Usage", "The accounts": starts a sentence */
  what: string;
  query: UseQueryResult<T>;
  loading?: ReactNode;
  children: (data: T) => ReactNode;
};

/**
 * Shows a query: skeleton after half a second, what went wrong with a button,
 * or the data. When the gateway stops answering, the last data stays with its time.
 */
export function Loaded<T>({ what, query, loading, children }: LoadedProps<T>) {
  const slow = useSlow(query.isPending && query.fetchStatus !== "idle");
  if (query.data !== undefined) {
    return (
      <>
        {query.isError && <Stale what={what} query={query} />}
        {children(query.data)}
      </>
    );
  }
  if (query.isError) return <Failed what={what} error={query.error} onRetry={() => void query.refetch()} />;
  if (!slow) return null;
  return (
    <>
      <p className="vh" role="status">
        Getting the numbers
      </p>
      {loading ?? <SkeletonRows />}
    </>
  );
}

function Stale<T>({ what, query }: { what: string; query: UseQueryResult<T> }) {
  const times = useTimes();
  useNow();
  return (
    <div className="px-card pb-3">
      <Note
        tone="out"
        role="status"
        action={
          <Button small onClick={() => void query.refetch()}>
            Try now
          </Button>
        }
      >
        {isCode(query.error, "unreachable") ? "The gateway does not answer." : `${what} could not be read again.`} This is from {times.moment(query.dataUpdatedAt)}.
      </Note>
    </div>
  );
}
