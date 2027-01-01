import { useQuery } from "@tanstack/react-query";
import { api, often } from "./client";

export type AuditEntry = {
  time: string;
  front?: string;
  person?: string;
  with_ai?: boolean;
  method: string;
  route: string;
  target?: string;
  detail?: string;
  status?: number;
  result: string;
};

/** The newest changes, for the short history of one key or account. `select` picks its lines */
export function useAudit<T = AuditEntry[]>(enabled: boolean, select?: (all: AuditEntry[]) => T) {
  return useQuery({
    queryKey: ["audit"],
    queryFn: ({ signal }) => api.get<{ entries: AuditEntry[] | null }>("/audit", { query: { limit: 1000 }, signal }).then((a) => a.entries ?? []),
    enabled,
    refetchInterval: often,
    select,
  });
}
