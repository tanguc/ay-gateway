import { useQuery } from "@tanstack/react-query";
import type { Forecast } from "./usage";
import { limitNotKnown } from "@/lib/words";
import { api, often } from "./client";

export type AccountState = "active" | "off" | "needs_sign_in" | "needs_verification" | "plan_ended" | "limit_reached" | "resting" | "error";

/** seen_at: when the provider said so. Missing from an older gateway */
export type Limit = { window: string; used_percent: number; resets_at?: string; seen_at?: string };

/** One line of the list with plans and bought keys, see "Accounts" in docs/management-api-v8.md */
export type Account = {
  id: string;
  kind: "plan" | "bought_key";
  provider: string;
  format: string;
  name: string;
  note: string;
  enabled: boolean;
  state: AccountState;
  until: string | null;
  /** where the owner confirms an account that needs_verification */
  verify_url?: string;
  billing: "plan" | "pay_by_use";
  /** plan name, when the provider says it */
  plan?: string;
  /** group of the access rules: main, or a name of the config */
  scope?: string;
  since?: string;
  /** who is signed in */
  email?: string;
  /** what changes of a plan name it by, with its file */
  auth_index?: string;
  /** its name for /accounts/settings, when that is not the id */
  file?: string;
  can_sign_in?: boolean;
  /** the key of Ask AI reaches it, so only owners and the admin key change it */
  ask_ai?: boolean;
  limits: Limit[];
  priority: number;
  /** the share, which counts while requests are split by share. Missing on a bought key whose keys differ */
  weight?: number;
  account_ids: string[];
  /** missing without the right to see keys */
  used_by?: { consumers: string[] };
  address?: string;
  /** its way out */
  proxy?: string;
  group?: number;
  keys?: {
    key: number;
    fingerprint: string;
    id: string;
    rank: number;
    enabled: boolean;
    state: AccountState;
    until: string | null;
    used_by?: { consumers: string[] };
  }[];
  models?: { name: string; alias?: string; on: boolean }[];
};

export type AccountGroup = { name: string; default: boolean; keys: number };

type SignInRow = { id: string; name?: string; email?: string; auth_index?: string; can_sign_in?: boolean };
/** list is null, with the code in list_error, while the config file can't be read. Then only the plans are there */
export type AccountsAnswer = { accounts: (Account | SignInRow)[]; list?: Account[] | null; list_error?: string; groups?: AccountGroup[] };

/** An older gateway sends the rows of the sign-ins as accounts, and this list beside them */
export function accountsOf({ accounts, list }: AccountsAnswer): Account[] {
  if (!list || accounts.some((row) => "kind" in row)) return accounts as Account[];
  const files = new Map(accounts.map((row) => [row.id, row as SignInRow]));
  return list.map((a) => {
    const file = files.get(a.id);
    return file ? { ...a, email: file.email, auth_index: file.auth_index, can_sign_in: file.can_sign_in, file: file.name } : a;
  });
}

const accountsQuery = {
  queryKey: ["accounts"],
  queryFn: ({ signal }: { signal: AbortSignal }) => api.get<AccountsAnswer>("/accounts", { signal }),
};

export function useAccounts(enabled = true) {
  return useQuery({ ...accountsQuery, select: accountsOf, enabled, refetchInterval: often });
}

const partOf = (answer: AccountsAnswer) => !!answer.list_error;

/** True while the bought keys are missing from the list, because the config file can't be read */
export function useAccountsPartly(enabled = true) {
  return useQuery({ ...accountsQuery, select: partOf, enabled }).data ?? false;
}

const groupsOf = (answer: AccountsAnswer) => answer.groups ?? [];

/** The groups of the access rules. An account is in one of them */
export function useAccountGroups(enabled = true) {
  return useQuery({ ...accountsQuery, select: groupsOf, enabled });
}

const windows = { "5h": ["5h", "five_hour"], week: ["7d", "week", "weekly", "seven_day"] };

export function limitOf(account: Account, window: keyof typeof windows) {
  return account.limits.find((one) => windows[window].includes(one.window));
}

/** What is left of a window in percent, null when that is not known, or is worth nothing now */
export function leftOf(account: Account, window: keyof typeof windows): number | null {
  const limit = account.state === "needs_sign_in" || account.state === "plan_ended" ? undefined : limitOf(account, window);
  return limit ? Math.max(0, 100 - limit.used_percent) : null;
}

/** In place of a limit that isn't there */
export function noLimit(a: Account) {
  if (a.kind === "bought_key") return "Pay by use";
  return a.state === "needs_sign_in" ? "Signed out" : a.state === "plan_ended" ? "Plan ended" : limitNotKnown;
}

export type Names = (id: string) => string;

/** Names of accounts by the ids that requests have */
export function namesOf(accounts: Account[] = []): Names {
  const names = new Map<string, string>();
  const places = ["first", "second", "third", "fourth", "fifth"];
  for (const one of accounts) {
    for (const id of one.account_ids) names.set(id, one.name);
    if ((one.keys?.length ?? 0) > 1) one.keys!.forEach((key, i) => names.set(key.id, `${one.name}, ${places[i] ?? `${i + 1}th`} key`));
    names.set(one.id, one.name);
  }
  // without the list, for a key manager with accounts of their own: a bought key is "provider:name:mark".
  // The gateway sends "" to a role that does not see accounts
  return (id) => (id ? (names.get(id) ?? /^[^:]+:(.+):[0-9a-f]{12}$/.exec(id)?.[1] ?? id.replace(/\.json$/, "")) : "An account");
}

const isWeek = (window: string) => window !== "5h" && window !== "five_hour";

/** The limit that ends first, null when all last */
export function runsOut(a: Account, forecasts: Forecast[] = [], now: Date) {
  let first: { at: number; week: boolean; resets: number } | null = null;
  for (const f of forecasts) {
    if (f.account !== a.id || f.state !== "runs_out" || !f.runs_out_at) continue;
    const at = Date.parse(f.runs_out_at);
    if (at > now.getTime() && (!first || at < first.at)) first = { at, week: isWeek(f.window), resets: Date.parse(f.resets_at ?? "") };
  }
  return first;
}
