import { useQuery } from "@tanstack/react-query";
import { setZone } from "@/lib/format";
import { rememberKeys } from "@/lib/words";
import { api } from "./client";

// GET /consumers. The design calls a consumer a key

export type KeyRules = {
  paused?: boolean;
  expires_at?: string | null;
  models?: string[] | null;
  tokens_per_day?: number | null;
  tokens_per_month?: number | null;
  requests_per_minute?: number | null;
};

type Period = { period: string; tokens: number; cache_read_tokens: number; estimated_tokens?: number };
/** what a key with rules has used, as the gateway counts it for the limits */
export type KeyUse = { day: Period; month: Period; requests_last_minute: number; saved: boolean };

export type Key = {
  name: string;
  managed_by: string;
  protected: boolean;
  scope: string;
  accounts: { id: string; provider: string; label?: string; disabled: boolean }[];
  /** last4: the last characters of the key. Missing for a short key and one the gateway no longer has */
  key_list: { fingerprint: string; last4?: string; present: boolean; ends_at?: string }[];
  created_at?: string;
  last_used_at?: string;
  state: "active" | "paused" | "expired" | "no_key" | "no_pool";
  rules: KeyRules | null;
  use?: KeyUse;
  /** free text of the person who made it: what the app is, whose it is */
  note?: string;
  /** its accounts, models and limits come from there */
  template?: string;
  usage_access?: "own" | "all";
  pool?: string;
  undo?: { at: string; pool: string; accounts: string[] } | null;
  /** Ask AI answers with this key: only owners and the admin key change it, its pool and its template */
  ask_ai?: boolean;
};

export type UnnamedKey = { fingerprint: string; last4?: string; index: number; first?: boolean; last_used_at?: string; note?: string; usage_name?: string; scope?: string; warning?: string; usage_access?: "own" | "all"; ask_ai?: boolean };

export type KeyList = {
  consumers: Key[];
  unnamed_list: UnnamedKey[];
  scope_list?: { fingerprint: string; last4?: string; note?: string; scope: string; index?: number; usage_name?: string; ask_ai?: boolean }[];
  /** what a key can be given. A key takes accounts of one group, and of the default group besides */
  accounts?: { id: string; provider: string; label?: string; disabled: boolean; scope: string }[];
  /** the group a key without a name reaches */
  default_scope?: string;
  /** names with rules in the config file but no pin: every request of theirs is refused */
  rules_without_pin?: string[];
  /** false: no token limits, their counts have no store */
  limits_available?: boolean;
  /** names of bought keys by account id */
  key_names?: Record<string, string>;
  /** do the access rules run on the current config? */
  active: boolean;
  refused?: boolean;
  /** what groups and accounts of a key are worth now, see docs/admin-page.md */
  limits: "limited" | "unlimited" | "closed" | "refused";
  /** anybody gets in, without a key */
  open: boolean;
  /** fingerprint of the gateway's own key */
  gateway_key: string;
  /** +01:00 */
  time_zone?: string;
};

export function useKeys(enabled = true) {
  return useQuery({
    queryKey: ["keys"],
    queryFn: async ({ signal }) => {
      const list = await api.get<KeyList>("/consumers", { signal });
      setZone(undefined, list.time_zone);
      rememberKeys(list);
      return list;
    },
    enabled,
  });
}

/** The pool the key of Ask AI follows, "" when it follows none */
export const askPool = (list?: Pick<KeyList, "consumers">) => list?.consumers.find((one) => one.ask_ai)?.pool ?? "";
