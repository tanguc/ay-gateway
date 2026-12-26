import { useQuery } from "@tanstack/react-query";
import { api, part } from "@/api/client";

export type Order = "fill-first" | "in-turn" | "by-share";
/** id is "" for someone who does not see accounts: they get how many there are */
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

export const poolsQuery = { queryKey: ["pools"], queryFn: ({ signal }: { signal: AbortSignal }) => api.get<PoolList>("/pools", { signal }) };

export function usePools(enabled: boolean) {
  return useQuery({ ...poolsQuery, enabled });
}

export type PoolBody = Partial<{ name: string; note: string; order: Order; accounts: { id: string; share?: number }[]; next_models: NextModels }>;
type Saved = { name: string; pool: Pool };

export const makePool = (body: PoolBody) => api.post<Saved>("/pools", body);
export const savePool = (name: string, body: PoolBody) => api.patch<Saved>(`/pools/${part(name)}`, body);
export const removePool = (name: string) => api.post(`/pools/${part(name)}/remove`);
export const undoPool = (name: string) => api.post<Saved>(`/pools/${part(name)}/undo`);
