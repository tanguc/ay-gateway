import { useQuery } from "@tanstack/react-query";
import { setZone } from "@/lib/format";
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

export type Key = {
  name: string;
  managed_by: string;
  protected: boolean;
  scope: string;
  accounts: { id: string; provider: string; disabled: boolean }[];
  key_list: { fingerprint: string; present: boolean; ends_at?: string }[];
  created_at?: string;
  last_used_at?: string;
  state: "active" | "paused" | "expired" | "no_key" | "no_pool";
  rules: KeyRules | null;
  use?: Record<string, unknown>;
  pool?: string;
  undo?: { at: string; pool: string; accounts: string[] } | null;
};

export type UnnamedKey = { fingerprint: string; index: number; first?: boolean; last_used_at?: string; usage_name?: string; scope?: string; warning?: string };

export type KeyList = {
  consumers: Key[];
  unnamed_list: UnnamedKey[];
  scope_list?: { fingerprint: string; scope: string }[];
  /** what a key can be given, with the group it belongs to */
  accounts?: { id: string; provider: string; label?: string; disabled: boolean; scope: string }[];
  /** the group a key without a name reaches */
  default_scope?: string;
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
      return list;
    },
    enabled,
  });
}
