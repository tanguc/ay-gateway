import { store } from "@/lib/store";

export type Area = "usage" | "keys" | "accounts" | "routing" | "logs" | "texts" | "history" | "people" | "settings" | "ask";
/** use is the one act of ask, which has no see */
/** "names" is for accounts alone: which account a line of the usage, the logs or the history is about. "see" has it in it */
export type Act = "see" | "change" | "remove" | "use" | "names";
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

/** What the gateway says when it does not know the name in the address (421 unknown_host). Nothing works from there */
export const wrongHost = store("");

// The token is worth nothing without the cookie, which scripts can't read. It
// stays in this tab and never leaves it: a new tab signs in again, and the
// gateway gives it a token of the same session. A channel
// between tabs is open to every script of this address, and nothing tells a
// tab of this page from another one that asks, see the README.
const slot = "ay-admin-tab";
const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("ay-admin");

export function token() {
  return sessionStorage.getItem(slot) ?? "";
}

// the name of who was signed in here, or is in another tab, for the sign-in form
let known = "";

/** The user name to start the sign-in form with, "" when none is known */
export const knownName = () => known;

const nameNow = () => {
  const now = session.get();
  return now.state === "in" ? (now.person?.name ?? "") : "";
};
session.watch(() => {
  known = nameNow() || known;
});

channel?.addEventListener("message", (event: MessageEvent<{ type?: string; name?: unknown }>) => {
  const { type, name } = event.data ?? {};
  if (type === "who" && nameNow()) channel.postMessage({ type: "name", name: nameNow() });
  if (type === "name" && typeof name === "string" && !known) known = name.slice(0, 200);
  if (type === "out") {
    known = "";
    end(true, false);
  }
});

/** Asks the other tabs who is signed in, for the name in the sign-in form. Nothing else crosses tabs */
export async function askName(wait = 150) {
  if (known || !channel) return;
  channel.postMessage({ type: "who" });
  for (let tries = wait / 15; !known && tries > 0; tries--) await new Promise((done) => setTimeout(done, 15));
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
  // who signs out leaves no name for the next person at this browser
  if (!ended && tell) known = "";
  sessionStorage.removeItem(slot);
  if (session.get().state !== "out") session.set({ state: "out", ended });
  // only a sign-out is told. A session the gateway ended is this tab's own:
  // somebody else signing in in another tab ends it, and telling would sign
  // that tab out again
  if (tell && !ended) channel?.postMessage({ type: "out" });
}

/** May this session do that? The gateway checks again, this only hides what would be refused */
export function allows(now: Session, area: Area, act: Act = "see") {
  if (now.state !== "in") return false;
  if (!now.person || now.person.owner) return true;
  const acts = now.person.rights[area] ?? [];
  return acts.includes(act) || (area === "accounts" && act === "names" && acts.includes("see"));
}

export function useCan() {
  const now = session.use();
  return (area: Area, act: Act = "see") => allows(now, area, act);
}

/** Whether a request of this session may name accounts: the gateway takes them from who sees accounts, and from a key manager within their own */
export function useNamesAccounts() {
  const can = useCan();
  const limited = !!useMe()?.person?.accounts;
  return can("accounts") || limited;
}

/** Whether the usage, the logs and the history say which account a line is about: also for a role with the names of accounts alone, which opens nothing else */
export function useReadsNames() {
  const can = useCan();
  return useNamesAccounts() || can("accounts", "names");
}

/** Somebody who is no owner. A session of the admin key counts as one */
export function useNoOwner() {
  const person = useMe()?.person;
  return !!person && !person.owner;
}

export function useMe() {
  const now = session.use();
  return now.state === "in" ? now : null;
}
