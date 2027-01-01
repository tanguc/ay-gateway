import { useQuery } from "@tanstack/react-query";
import { api, often } from "@/api/client";
import type { Entry } from "./words";

export type History = {
  enabled: boolean;
  /** changes the gateway could not write down since it started */
  missed: number;
  warning?: string;
  entries: Entry[];
};

/** The most the gateway gives at once */
export const most = 1000;

export const historyQuery = { queryKey: ["history"], queryFn: ({ signal }: { signal: AbortSignal }) => api.get<History>("/audit", { query: { limit: most }, signal }) };

export function useHistory(enabled = true) {
  return useQuery({ ...historyQuery, enabled, refetchInterval: often });
}
