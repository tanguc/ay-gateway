import { store } from "./store";

export type Toast = {
  text: string;
  tone?: "plain" | "warn";
  /** shows Undo. The toast then stays 10 seconds in place of 4 */
  undo?: () => void | Promise<unknown>;
};

export const toasts = store<(Toast & { id: number }) | null>(null);

let id = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

export function toast(one: Toast | string) {
  const next = typeof one === "string" ? { text: one } : one;
  clearTimeout(timer);
  toasts.set({ ...next, id: ++id });
  timer = setTimeout(closeToast, next.undo ? 10_000 : next.tone === "warn" ? 8000 : 4000);
}

export function closeToast() {
  clearTimeout(timer);
  toasts.set(null);
}
