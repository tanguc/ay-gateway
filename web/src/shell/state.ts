import { store } from "@/lib/store";

/** where the main button of a page goes on a phone */
export const thumb = store<HTMLElement | null>(null);

export const searchOpen = store(false);
export const menuOpen = store(false);

export type Ask = {
  open: boolean;
  /** sent when the panel opens, like "What is wrong with the config file?" */
  question?: string;
};
export const ask = store<Ask>({ open: false });

/** Opens the Ask AI panel, with a first question when there is one */
export function openAsk(question?: string) {
  menuOpen.set(false);
  searchOpen.set(false);
  ask.set({ open: true, question });
}
/** true while the panel shows something only once, like a new key. It can't be closed then */
export const askStays = store(false);
export const closeAsk = () => void (askStays.get() || ask.set({ open: false }));
export const flipAsk = () => (ask.get().open ? closeAsk() : openAsk());
