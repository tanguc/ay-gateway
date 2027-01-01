import { useQuery } from "@tanstack/react-query";
import { api, often } from "./client";

export type ModelAccount = { id: string; name: string; provider: string; asked_as?: string[]; enabled: boolean };
export type Model = {
  /** what a request names */
  id: string;
  name: string;
  other_names: string[];
  accounts: ModelAccount[];
  /** the accounts that leave it out. Not in the list of one key */
  left_out?: { id: string; name: string; provider: string }[];
  /** every account that could have it leaves it out. It stays listed, so that it can be switched on again */
  off?: boolean;
  /** missing without the right to see keys */
  keys?: string[];
};

/** All models, or those one key sees */
export const modelsQuery = (consumer = "") => ({
  queryKey: ["models", consumer],
  queryFn: ({ signal }: { signal: AbortSignal }) => api.get<{ models: Model[] }>("/models", { query: { consumer }, signal }).then((a) => a.models),
});

export function useModels(consumer = "", enabled = true) {
  return useQuery({ ...modelsQuery(consumer), enabled, refetchInterval: often });
}

/** What a login file holds next to the login, as GET /accounts/settings gives it */
export type AccountSettings = {
  priority: number | null;
  weight: number | null;
  excluded_models: string[];
  odd_aliases: boolean;
  aliases: { name: string; alias: string; fork: boolean }[];
};

export const readSettings = (file: string, signal?: AbortSignal) => api.get<AccountSettings>("/accounts/settings", { query: { name: file }, signal });
