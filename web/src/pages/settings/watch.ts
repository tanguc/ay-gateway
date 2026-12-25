export type Watch = {
  /** the start of the gateway that ran when the wait began. Missing when nobody knows */
  startedAt?: string;
  goneAt?: number;
};

/**
 * One look at the gateway. seen: when it says it started, "" when it answers
 * without saying, null when it doesn't answer. A fast restart can fall between
 * two looks, so another start counts as well as a silence.
 */
export function watchStep(watch: Watch, seen: string | null, now: number): { watch: Watch; back: boolean; seconds?: number } {
  if (seen === null) return { watch: { ...watch, goneAt: watch.goneAt ?? now }, back: false };
  const known = !!seen && !!watch.startedAt;
  const restarted = known && Date.parse(seen) !== Date.parse(watch.startedAt!);
  // silent for a moment, but still the same run: only the connection was gone
  if (known && !restarted) return { watch: { startedAt: watch.startedAt }, back: false };
  if (restarted || watch.goneAt !== undefined) {
    return { watch, back: true, seconds: watch.goneAt === undefined ? undefined : Math.max(1, Math.round((now - watch.goneAt) / 1000)) };
  }
  return { watch: { ...watch, startedAt: watch.startedAt || seen || undefined }, back: false };
}
