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
  /** the share, 1 when missing. Only a plan has one */
  weight?: number;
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

/** `list` has plans and bought keys. `accounts` is the earlier form with the plans alone, which knows the shares */
export type AccountAnswer = { list?: Account[]; accounts?: (Partial<Account> & { id: string })[] };

export function accountsOf({ list, accounts = [] }: AccountAnswer): Account[] {
  if (!list) return accounts as Account[];
  const earlier = new Map(accounts.map((a) => [a.id, a]));
  return list.map((a) => ({ ...a, weight: a.weight ?? earlier.get(a.id)?.weight, file: earlier.get(a.id)?.name }));
}

export function useAccounts(enabled = true) {
  return useQuery({
    queryKey: ["accounts"],
    queryFn: ({ signal }) => api.get<AccountAnswer>("/accounts", { signal }).then(accountsOf),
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
