// What the gateway leaves out for someone who does not see accounts, see
// internal/adminpage/noaccounts.go: every account comes without its id, so a
// list says how many there are, and a text says "(an account)". With the names
// of accounts alone the usage, the logs and the history say which account.
import { accountList } from "./data";

type Json = Record<string, any>;

const words = [...new Set(accountList().flatMap((a) => [a.id, a.name, ...a.account_ids]))].filter((word) => word.length >= 4).sort((a, b) => b.length - a.length);
const hide = (text = "") => words.reduce((out, word) => out.replaceAll(word, "(an account)"), text);
// the routes whose target in the history is a key, a setting or a person
const ofKeys = /^\/(admin\/api|v8\/management\/(access|config|config-file|config-versions|consumers|gateway|key-templates|observability|plugins|server|unnamed-keys))(\/|$)/;

function line(one: Json): Json {
  const { upstream_host: _, ...rest } = one;
  for (const field of ["account", "account_ref", "account_name"]) if (field in rest) rest[field] = "";
  return rest;
}

const unnamed = (list: Json[] | undefined, ...keep: string[]) => (list ?? []).map((one) => ({ id: "", ...Object.fromEntries(keep.filter((f) => f in one).map((f) => [f, one[f]])) }));
const blanks = (list: unknown[] | undefined) => (list ?? []).map(() => "");

function unnamedKey(key: Json) {
  return { ...key, accounts: unnamed(key.accounts, "disabled"), credential_globs: blanks(key.credential_globs), shared_globs: blanks(key.shared_globs), answers: key.answers && { ...key.answers, accounts: unnamed(key.answers.accounts, "share") } };
}

// with the names alone the host of a bought key still stays out
const noHost = ({ upstream_host: _, ...rest }: Json): Json => rest;

/** The answer of a route as such a person gets it. names is for the right to the names of accounts alone */
export function withoutAccounts(route: string, body: Json, names = false): Json {
  const out = { ...body };
  if (Array.isArray(out.consumers)) Object.assign(out, { consumers: out.consumers.map(unnamedKey), accounts: [], key_names: {} });
  if (out.consumer?.accounts) out.consumer = unnamedKey(out.consumer);
  if (/\/answers$/.test(route)) {
    const own = (out.accounts as Json[]).filter((a) => a.reachable !== false);
    Object.assign(out, { answers: blanks(out.answers), accounts: unnamed(own, "disabled", "answers", "reachable", "reasons") });
  }
  if (route === "GET /people") Object.assign(out, { people: out.people.map((p: Json) => ({ ...p, accounts: p.accounts && blanks(p.accounts) })), invites: out.invites.map((i: Json) => ({ ...i, accounts: i.accounts && blanks(i.accounts) })) });
  if (route === "GET /people/:id" && out.accounts) out.accounts = blanks(out.accounts);
  if (names) {
    if (route === "GET /usage/stats") out.groups = out.groups.map(noHost);
    return out;
  }
  if (route === "GET /usage/stats") out.groups = out.groups.map(line);
  if (route === "GET /usage/limits") out.limits = out.limits.map(line);
  if (route === "GET /usage/forecast") out.forecasts = out.forecasts.map(line);
  if (route === "GET /tries" || route === "GET /logs/requests") out.requests = out.requests.map((one: Json) => ({ ...one, tries: one.tries?.map(line) }));
  if (route === "GET /logs/messages") out.messages = out.messages.map((one: Json) => ({ ...one, text: hide(one.text) }));
  if (route === "GET /logs/requests/text") out.parts = out.parts.map((one: Json) => ({ ...one, text: hide(one.text) }));
  if (route === "GET /audit") out.entries = out.entries.map((one: Json) => ({ ...one, target: hide(ofKeys.test(one.route) ? one.target : ""), detail: hide(one.detail) }));
  return out;
}

/** The live usage is a stream, so its route calls this itself */
export const unnamedLine = line;
export const lineWithoutHost = noHost;
