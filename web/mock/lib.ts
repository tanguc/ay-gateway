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
/** "GET /pools", "POST /pools/:name/remove" */
export type Routes = Record<string, Handler>;

export class Refusal {
  constructor(
    readonly status: number,
    readonly body: Record<string, unknown>,
  ) {}
}

/** return refuse(409, "pool_in_use", "Keys use it.", { consumers: [...] }) */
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

type Json = Record<string, any>;

const unnamed = (list: Json[] | undefined, ...keep: string[]) => (list ?? []).map((one) => ({ id: "", ...Object.fromEntries(keep.filter((f) => f in one).map((f) => [f, one[f]])) }));
const blanks = (list: unknown[] | undefined) => (list ?? []).map(() => "");

function unnamedKey(key: Json) {
  return { ...key, accounts: unnamed(key.accounts, "disabled"), credential_globs: blanks(key.credential_globs), shared_globs: blanks(key.shared_globs), undo: key.undo && { ...key.undo, accounts: blanks(key.undo.accounts) } };
}

/**
 * What the gateway leaves out for someone who does not see accounts, see
 * internal/adminpage/noaccounts.go: every account comes without its id, so a
 * list says how many there are.
 */
export function withoutAccounts(route: string, body: Json): Json {
  const out = { ...body };
  if (Array.isArray(out.consumers)) Object.assign(out, { consumers: out.consumers.map(unnamedKey), accounts: [], key_names: {} });
  if (out.consumer?.accounts) out.consumer = unnamedKey(out.consumer);
  if (/\/answers$/.test(route)) {
    const own = (out.accounts as Json[]).filter((a) => !a.reasons?.some((r: Json) => ["not_in_accounts", "not_in_pool", "other_group"].includes(r.reason)));
    Object.assign(out, { answers: blanks(out.answers), accounts: unnamed(own, "disabled", "answers", "reachable", "reasons") });
  }
  if (route === "GET /people") Object.assign(out, { people: out.people.map((p: Json) => ({ ...p, accounts: p.accounts && blanks(p.accounts) })), invites: out.invites.map((i: Json) => ({ ...i, accounts: i.accounts && blanks(i.accounts) })) });
  if (route === "GET /people/:id" && out.accounts) out.accounts = blanks(out.accounts);
  return out;
}
