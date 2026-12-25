import { useQuery } from "@tanstack/react-query";
import { api, part } from "@/api/client";

export type Order = "fill-first" | "in-turn" | "by-share";
export type PoolAccount = { id: string; share: number | null; present?: boolean; provider?: string; kind?: string };
export type NextModels = { on: boolean; models: string[] };
export type Pool = {
  name: string;
  note: string;
  order: Order;
  accounts: PoolAccount[];
  next_models: NextModels;
  used_by: string[];
  /** keys whose accounts were changed by hand in the config */
  differ: string[];
  undo: { at: string } | null;
  /** keys this person can't see use it too */
  shared: boolean;
};
export type PoolList = { pools: Pool[]; keys_without_pool: string[] };

export function usePools(enabled: boolean) {
  return useQuery({ queryKey: ["pools"], queryFn: ({ signal }) => api.get<PoolList>("/pools", { signal }), enabled });
}

export type PoolBody = Partial<{ name: string; note: string; order: Order; accounts: { id: string; share?: number }[]; next_models: NextModels }>;
type Saved = { name: string; pool: Pool };

export const makePool = (body: PoolBody) => api.post<Saved>("/pools", body);
export const savePool = (name: string, body: PoolBody) => api.patch<Saved>(`/pools/${part(name)}`, body);
export const removePool = (name: string) => api.post(`/pools/${part(name)}/remove`);
export const undoPool = (name: string) => api.post<Saved>(`/pools/${part(name)}/undo`);

export type Model = { id: string; name?: string; accounts: { id: string }[] };

/** Every model with the accounts that have it */
export function useModels(enabled: boolean) {
  return useQuery({ queryKey: ["pools-models"], queryFn: ({ signal }) => api.get<{ models: Model[] }>("/models", { signal }).then((a) => a.models), enabled });
}
