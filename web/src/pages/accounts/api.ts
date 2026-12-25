import { useQuery } from "@tanstack/react-query";
import { type Account, type AccountsAnswer, accountsOf } from "@/api/accounts";
import { api } from "@/api/client";

// Everything the Accounts pages read and change. A refused optional read hides
// its part of the page

export type Forecast = {
  account: string;
  window: string;
  used_percent: number;
  seen_at?: string;
  resets_at?: string;
  state: "runs_out" | "lasts" | "used_up" | "unknown";
  runs_out_at?: string;
};

/** When limits run out, by account and window */
export function useForecast(enabled: boolean) {
  return useQuery({
    queryKey: ["accounts-forecast"],
    queryFn: ({ signal }) => api.get<{ forecasts: Forecast[] }>("/usage/forecast", { signal }).then((a) => a.forecasts ?? []),
    enabled,
    refetchInterval: 60_000,
  });
}

export type LimitHistory = { limits: { account: string; window: string; points: [number, number, number][] }[] };

export function useLimitHistory(account: string, from: string, to: string, enabled: boolean) {
  return useQuery({
    queryKey: ["accounts-limits", account, from, to],
    queryFn: ({ signal }) => api.get<LimitHistory>("/usage/limits", { query: { account, from, to }, signal }),
    enabled,
    staleTime: 300_000,
  });
}

export type Alias = { name: string; alias: string; fork?: boolean };
export type Settings = {
  priority: number | null;
  weight: number | null;
  note: string;
  prefix?: string;
  proxy: string;
  excluded_models: string[];
  aliases: Alias[];
};

/** The name a plan has in the routes that change it */
export const fileOf = (a: Pick<Account, "id" | "file">) => a.file ?? a.id;

export function useSettings(a: Account | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["accounts-settings", a?.id],
    queryFn: ({ signal }) => api.get<Settings>("/accounts/settings", { query: { name: fileOf(a!) }, signal }),
    enabled: enabled && a?.kind === "plan",
  });
}

export type PlanModel = { id: string; display_name?: string };

export function usePlanModels(a: Account | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["accounts-models", a?.id],
    queryFn: ({ signal }) => api.get<{ models: PlanModel[] }>("/accounts/models", { query: { id: a!.id }, signal }),
    enabled: enabled && !!a,
  });
}

export type AuditEntry = { time: string; person?: string; method: string; route: string; target?: string; detail?: string; status: number; result: string };

export function useAudit(enabled: boolean) {
  return useQuery({
    queryKey: ["accounts-audit"],
    queryFn: ({ signal }) => api.get<{ entries: AuditEntry[] | null }>("/audit", { query: { limit: 1000 }, signal }).then((a) => a.entries ?? []),
    enabled,
    staleTime: 60_000,
  });
}

/** The list as it is now, past what is kept */
export const readAccounts = () => api.get<AccountsAnswer>("/accounts").then(accountsOf);

// sign-ins

export type SignInStart = { url: string; state: string; code?: string; device?: boolean; expires_in?: number };
export type SignedIn = { id: string; file: string; auth_index: string; name: string; email?: string; plan?: string; scope?: string; enabled: boolean; new: boolean };
export type SignInState = { status: "ok" | "wait" | "error"; error?: string; requires_sign_in?: boolean; account?: SignedIn; reach?: Reach };

export const signInAgain = (a: Account) => api.post<SignInStart>("/accounts/sign-in", { name: fileOf(a), auth_index: a.auth_index });
export const signInNew = (provider: string, host = "") => api.post<SignInStart>("/accounts/sign-in", { provider, ...(host && { host }) });
export const signInState = (state: string) => api.get<SignInState>("/accounts/sign-in", { query: { state } });
export const signInAddress = (state: string, address: string) => api.post("/accounts/sign-in/address", { state, address });
export const signInStop = (state: string) => api.delete("/accounts/sign-in", { query: { state } });

// changes of a plan

export type PlanChange = Partial<{ new_name: string; priority: number; weight: number; note: string; proxy: string; excluded_models: string[]; aliases: Alias[] }>;
export const changePlan = (a: Pick<Account, "id" | "file">, change: PlanChange) => api.post("/accounts/settings", { name: fileOf(a), ...change });

export type TestAnswer = { verified: boolean; error?: string; status: number; ms: number };
export const testAccount = (id: string, model: string) => api.post<TestAnswer>("/accounts/test", { id, model });
export const askModelsAgain = (a: Account) => api.post<{ source: "account" | "catalog"; models: { name: string }[] }>("/accounts/models/refresh", { id: a.id });

export type ScopeCheck = { from: string; to: string; gains: string[]; loses: string[]; reach: Reach };
export const checkScope = (id: string, scope: string) => api.post<ScopeCheck>("/accounts/scope/check", { id, scope });
export const moveTo = (id: string, scope: string, reach: Reach) => api.post("/accounts/scope", { id, scope, reach });

// bought keys

export type Reach = { group?: string; named?: string[]; whole?: number; limits?: string; keys?: number; anyone?: boolean; login?: boolean };
export type NewBought = {
  provider: string;
  /** -1 for a new account */
  group: number;
  group_name: string;
  key: string;
  base_url: string;
  prefix: string;
  proxy: string;
  priority?: number;
  models: { name: string; alias: string }[];
  /** the key it takes the place of */
  replaces?: { key: number; fingerprint: string };
};
export type CheckAnswer = { id: string; reach: Reach; ok: boolean; reason?: string; message?: string; models?: { name: string }[]; ms?: number };

export const checkBought = (one: NewBought) => api.post<CheckAnswer>("/providers/check", one);
export const addBought = (one: NewBought, reach: Reach, anyway: boolean) => api.post("/providers", { ...one, reach, ...(anyway && { save_anyway: true }) });

const whole = (a: Account) => ({ provider: a.provider, group: a.group, name: a.name });
export type BoughtKey = NonNullable<Account["keys"]>[number];
export const replaceBought = (a: Account, key: BoughtKey, fresh: string, anyway: boolean) =>
  api.post("/providers/replace", { provider: a.provider, group: a.group, key: key.key, fingerprint: key.fingerprint, new_key: fresh, ...(anyway && { save_anyway: true }) });

export type BoughtChange = Partial<{
  /** a key the account has now. People send it with a new base_url or proxy */
  current_key: string;
  new_name: string;
  base_url: string;
  proxy: string;
  priority: number;
  note: string;
  ranks: { key: number; fingerprint: string; rank: number }[];
  models: { name: string; on: boolean }[];
}>;
export const changeBought = (a: Account, change: BoughtChange) => api.post("/providers/change", { ...whole(a), ...change });

// both

export const switchPlan = (file: string, on: boolean) => api.post("/accounts/status", { name: file, disabled: !on });
export const switchAccount = (a: Account, on: boolean) =>
  a.kind === "plan" ? switchPlan(fileOf(a), on) : api.post("/providers/status", { ...whole(a), off: !on });

export const removeAccount = (a: Account, typed: string) =>
  a.kind === "plan" ? api.post("/accounts/remove", { name: fileOf(a), confirm_name: typed }) : api.post("/providers/remove", { ...whole(a), confirm_name: typed });
