import { useQuery, useQueryClient } from "@tanstack/react-query";
import { plural, setZone } from "@/lib/format";
import { list, rememberKeys } from "@/lib/words";
import { api, often, part } from "./client";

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
export type Order = "gateway" | "fill-first" | "in-turn" | "by-share";
export type NextModels = { on: boolean; models: string[] };
/** id is "" for someone who does not see accounts: they get how many there are */
export type Answerer = { id: string; share?: number | null };
/** Who answers for a key. A key that follows another one shows what that one has */
export type Answers = {
  /** gateway: what the page Routing says for all */
  order: Order;
  accounts: Answerer[] | null;
  next_models?: NextModels | null;
  /** the key it follows, "" for accounts of its own */
  same_as?: string;
  followed_by?: string[] | null;
  /** somebody changed its accounts by hand in the config file */
  differs?: boolean;
};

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
  state: "active" | "paused" | "expired" | "no_key" | "no_accounts";
  rules: KeyRules | null;
  use?: KeyUse;
  /** free text of the person who made it: what the app is, whose it is */
  note?: string;
  /** its accounts, models and limits come from there */
  template?: string;
  usage_access?: "own" | "all";
  answers?: Answers;
  /** null when there is no change of who answers to take back */
  undo?: { at: string } | null;
  /** Ask AI answers with this key: only owners and the admin key change it, the key it follows and its template */
  ask_ai?: boolean;
  /** the people whose computers get a command for it. Somebody who does not see people gets only themselves */
  users?: { id: string; name: string }[];
  /** how many more there are, for somebody who does not see people */
  other_users?: number;
};

/** What ay calls the command of a key */
export const commandOf = (name: string) => `ay-${name}`;

/** Its people by name, and how many more this reader is not told about */
export function usersText(key: Pick<Key, "users" | "other_users"> | undefined, me = ""): string {
  const names = (key?.users ?? []).map((one) => (one.id === me ? "You" : one.name)).sort((a, b) => Number(b === "You") - Number(a === "You"));
  const more = key?.other_users ?? 0;
  if (!more) return list(names);
  return names.length ? `${names.join(", ")} and ${plural(more, "other")}` : plural(more, "person", "people");
}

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

/** The list with the people of one key as the gateway just answered them */
export function withUsers(list: KeyList | undefined, answer: Pick<Key, "name" | "users" | "other_users">) {
  const { name, users, other_users } = answer;
  return list && { ...list, consumers: list.consumers.map((one) => (one.name === name ? { ...one, users, other_users } : one)) };
}

/** Adds and takes away people of a key. Only who changes is sent: the list on the page may be old */
export function useChangeUsers(name: string) {
  const client = useQueryClient();
  return async (change: { add: string[] } | { remove: string[] }) => {
    const { consumer } = await api.patch<{ consumer: Key }>(`/consumers/${part(name)}/users`, change);
    // a list that is on its way may be from before
    await client.cancelQueries({ queryKey: ["keys"] });
    client.setQueryData<KeyList>(["keys"], (list) => withUsers(list, consumer));
    return consumer;
  };
}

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
    refetchInterval: often,
  });
}

/** The key that the one of Ask AI follows, "" when it follows none */
export const askFollows = (list?: Pick<KeyList, "consumers">) => list?.consumers.find((one) => one.ask_ai)?.answers?.same_as ?? "";

/** What a key reaches, in the order its accounts answer */
export function reachOf(key: Pick<Key, "accounts" | "answers">) {
  const at = new Map((key.answers?.accounts ?? []).map((one, i) => [one.id, i]));
  return [...key.accounts].sort((a, b) => (at.get(a.id) ?? at.size) - (at.get(b.id) ?? at.size));
}
