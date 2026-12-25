import { useSyncExternalStore } from "react";

/** A value outside of React with a hook to read it */
export function store<T>(first: T) {
  let value = first;
  const watchers = new Set<() => void>();
  const get = () => value;
  return {
    get,
    set(next: T) {
      if (Object.is(next, value)) return;
      value = next;
      for (const call of watchers) call();
    },
    /** for code outside of React. Returns how to stop */
    watch(call: () => void) {
      watchers.add(call);
      return () => watchers.delete(call);
    },
    use: () =>
      useSyncExternalStore((call) => {
        watchers.add(call);
        return () => watchers.delete(call);
      }, get),
  };
}
