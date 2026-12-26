// Small parts for the routes of the mock server. See README, "The mock server".

export type Ctx = {
  params: Record<string, string>;
  query: URLSearchParams;
  // bodies are what the page under work sends
  body: any;
  /** from the cookie `mock`: what this browser wants to see */
  flags: Set<string>;
  now: Date;
};

export type Handler = (ctx: Ctx) => unknown;
/** "GET /consumers", "POST /consumers/:name/revoke" */
export type Routes = Record<string, Handler>;

export class Refusal {
  constructor(
    readonly status: number,
    readonly body: Record<string, unknown>,
  ) {}
}

/** return refuse(409, "followed", "Other keys follow it.", { consumers: [...] }) */
export const refuse = (status: number, error: string, message = error, more: Record<string, unknown> = {}) => new Refusal(status, { error, message, ...more });

const confirming = new WeakMap<Handler, (ctx: Ctx) => boolean>();

/** The route wants the password, or the admin key, before each request. `when` picks the requests it is asked for */
export function asks(handler: Handler, when: (ctx: Ctx) => boolean = () => true): Handler {
  const own: Handler = (ctx) => handler(ctx);
  confirming.set(own, when);
  return own;
}
/** Asked only with `management.confirm-changes: always`, the flag `always` of the cookie. `each` names what is asked anyway */
export const asksIfSet = (handler: Handler, each: (ctx: Ctx) => boolean = () => false) => asks(handler, (ctx) => ctx.flags.has("always") || each(ctx));
export const wantsConfirm = (handler: Handler, ctx: Ctx) => confirming.get(handler)?.(ctx) ?? false;

/**
 * What one browser changed, kept as long as the mock server runs. The cookie holds
 * its id as `<name>:<uuid>`, so two browsers at once, and the screens of
 * `bun run shots`, never see each other's changes. Pass `change` before writing.
 */
export function perBrowser<T>(name: string, fresh: (flags: Set<string>) => T) {
  const states = new Map<string, T>();
  return (flags: Set<string>, change = false): T => {
    const id = [...flags].find((f) => f.startsWith(`${name}:`));
    if (id && states.has(id)) return states.get(id)!;
    const state = fresh(flags);
    if (change) {
      const next = `${name}:${crypto.randomUUID()}`;
      if (id) flags.delete(id);
      flags.add(next);
      states.set(next, state);
    }
    return state;
  };
}

/** Signed in as somebody who is no owner. deputy: every right an owner has, and still none */
export const noOwner = (flags: Set<string>) => flags.has("manager") || flags.has("viewer") || flags.has("deputy");

/** The time of the mock. MOCK_NOW fixes it, for screenshots */
export const now = () => new Date(process.env.MOCK_NOW || Date.now());

export const offset = "+01:00";
const shift = 3600_000;
/** the day of a time where the gateway is */
export const dayOf = (at: Date) => new Date(at.getTime() + shift).toISOString().slice(0, 10);
export const startOf = (day: string) => new Date(`${day}T00:00:00${offset}`);

export const ago = (minutes: number) => new Date(now().getTime() - minutes * 60_000).toISOString();
export const ahead = (minutes: number) => ago(-minutes);

/** the same numbers at every start */
export function rng(seed: number) {
  let a = Math.imul(seed, 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A role that does not see accounts: the gateway sends it no names of them, see unnamed.ts */
export const seesNoAccounts = (flags: Set<string>) => !flags.has("adminkey") && (flags.has("recruiter") || flags.has("auditor") || flags.has("reader"));

/** One of them that has the names of accounts alone: the usage, the logs and the history say which account */
export const readsNames = (flags: Set<string>) => flags.has("reader");
