import { useEffect, useRef } from "react";

// somebody who leaves the page open halfway down a busy log
const most = 1000;

/**
 * The rows for somebody in the middle of a list: new ones come on top, and the ones on screen keep their place even when the
 * newest page no longer has them. The browser holds the scroll position as long as rows only come in above it
 */
export function kept<T>(old: T[], now: T[], id: (row: T) => string): T[] {
  const fresh = new Map(now.map((row) => [id(row), row]));
  const known = new Set(old.map(id));
  const last = now.findLastIndex((row) => known.has(id(row)));
  // nothing in common: what came between is missing, so the newest page it is
  if (last < 0) return now;
  const isNew = (row: T) => !known.has(id(row));
  return [...now.slice(0, last).filter(isNew), ...old.map((row) => fresh.get(id(row)) ?? row), ...now.slice(last + 1)].slice(0, Math.max(most, now.length));
}

/** `rows` as they are at the top of the page, and `kept` further down. `of` says which list it is */
export function useReading<T>(rows: T[], id: (row: T) => string, of: string): T[] {
  const shown = useRef({ of, from: rows, rows });
  const was = shown.current;
  let next = rows;
  if (was.of === of && (document.querySelector(".scrl")?.scrollTop ?? 0) > 0) next = was.from === rows ? was.rows : kept(was.rows, rows, id);
  useEffect(() => {
    shown.current = { of, from: rows, rows: next };
  });
  return next;
}
