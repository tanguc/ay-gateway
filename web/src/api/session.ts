import { store } from "@/lib/store";

export type Area = "usage" | "keys" | "accounts" | "providers" | "routing" | "logs" | "texts" | "history" | "people" | "settings";
export type Act = "see" | "change" | "remove";
export type Rights = Partial<Record<Area, Act[]>>;

export type Person = {
  id: string;
  name: string;
  role: string;
  role_name: string;
  owner: boolean;
  rights: Rights;
  /** null for all, or the accounts a key manager is limited to */
  accounts: string[] | null;
  session: string;
};

/** Without a person it is a session of the admin key, which may do everything */
export type SessionInfo = { version: string; idle_minutes: number; person?: Person };
export type SignInAnswer = SessionInfo & { token: string };

export type Session =
  | { state: "starting" }
  // ended: there was a session, so the page says so and comes back after a sign-in
  | { state: "out"; ended: boolean }
  | ({ state: "in" } & SessionInfo);

export const session = store<Session>({ state: "starting" });

// The token is worth nothing without the cookie, which scripts can't read. It
// stays in this tab and is handed to a new tab of this page on request, so it
// is never written where it outlives the browser.
const slot = "ay-admin-tab";
const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("ay-admin");

export function token() {
  return sessionStorage.getItem(slot) ?? "";
}

channel?.addEventListener("message", (event: MessageEvent<{ type?: string; token?: string }>) => {
  const { type, token: given } = event.data ?? {};
  if (type === "ask" && token() && session.get().state === "in") channel.postMessage({ type: "give", token: token() });
  if (type === "give" && given && !token()) sessionStorage.setItem(slot, given);
  if (type === "out") end(true, false);
});

/** Asks the other tabs for the session. Resolves at once when this tab has one */
export async function borrow(wait = 150) {
  if (token() || !channel) return;
  channel.postMessage({ type: "ask" });
  for (let tries = wait / 15; !token() && tries > 0; tries--) await new Promise((done) => setTimeout(done, 15));
}

export function begin(answer: SignInAnswer) {
  const { token: fresh, ...info } = answer;
  sessionStorage.setItem(slot, fresh);
  session.set({ state: "in", ...info });
}

/** Keeps the token of a sign-in that has a second step, without opening the back office */
export function hold(answer: SignInAnswer) {
  sessionStorage.setItem(slot, answer.token);
}

export function end(ended: boolean, tell = true) {
  sessionStorage.removeItem(slot);
  if (session.get().state !== "out") session.set({ state: "out", ended });
  if (tell) channel?.postMessage({ type: "out" });
}

/** May this session do that? The gateway checks again, this only hides what would be refused */
export function allows(now: Session, area: Area, act: Act = "see") {
  if (now.state !== "in") return false;
  if (!now.person || now.person.owner) return true;
  return now.person.rights[area]?.includes(act) ?? false;
}

export function useCan() {
  const now = session.use();
  return (area: Area, act: Act = "see") => allows(now, area, act);
}

export function useMe() {
  const now = session.use();
  return now.state === "in" ? now : null;
}
