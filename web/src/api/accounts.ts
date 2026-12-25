import { useQuery } from "@tanstack/react-query";
import { api } from "./client";

export type AccountState = "active" | "off" | "needs_sign_in" | "limit_reached" | "resting" | "error";

export type Limit = { window: string; used_percent: number; resets_at?: string };

/** One line of the list with plans and bought keys, see "Accounts" of the pools contract */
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
  billing: "plan" | "pay_by_use";
  /** plan name, when the provider says it */
  plan?: string;
  limits: Limit[];
  priority: number;
  /** its name for /accounts/settings, when that is not the id */
  file?: string;
  account_ids: string[];
  /** missing without the right to see keys */
  used_by?: { consumers: string[]; pools: string[] };
  address?: string;
  group?: number;
  keys?: {
    key: number;
    fingerprint: string;
    id: string;
    rank: number;
    enabled: boolean;
    state: AccountState;
    until: string | null;
    used_by?: { consumers: string[]; pools: string[] };
  }[];
  models?: { name: string; alias?: string; on: boolean }[];
};

type SignInRow = { id: string; name?: string; weight?: number };
export type AccountsAnswer = { accounts: (Account | SignInRow)[]; list?: Account[] };

/** An older gateway sends the rows of the sign-ins as accounts, and this list beside them */
export function accountsOf({ accounts, list }: AccountsAnswer): Account[] {
  if (!list || accounts.some((row) => "kind" in row)) return accounts as Account[];
  const files = new Map(accounts.map((row) => [row.id, row]));
  return list.map((a) => ({ ...a, file: files.get(a.id)?.name }));
}

export function useAccounts(enabled = true) {
  return useQuery({
    queryKey: ["accounts"],
    queryFn: ({ signal }) => api.get<AccountsAnswer>("/accounts", { signal }).then(accountsOf),
    enabled,
  });
}

/** The share of each plan by its id. Only the list of the sign-ins has it */
export function useShares(enabled = true) {
  return useQuery({
    queryKey: ["accounts", "shares"],
    queryFn: ({ signal }) => api.get<{ accounts: SignInRow[] }>("/accounts", { query: { logins: 1 }, signal }).then((a) => new Map(a.accounts.map((one) => [one.id, one.weight ?? 1]))),
    enabled,
  });
}

const windows = { "5h": ["5h", "five_hour"], week: ["7d", "week", "weekly", "seven_day"] };

export function limitOf(account: Account, window: keyof typeof windows) {
  return account.limits.find((one) => windows[window].includes(one.window));
}

/** What is left of a window in percent, null when the account has none */
export function leftOf(account: Account, window: keyof typeof windows): number | null {
  const limit = limitOf(account, window);
  return limit ? Math.max(0, 100 - limit.used_percent) : null;
}
