import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCan } from "./session";
import { api } from "./client";

export type ConfigProblem = { line?: number; field?: string; reason?: string };
export type ConfigFile = {
  valid: boolean;
  problem?: ConfigProblem | null;
  /** what putting back would change. null when the file can't be read at all */
  changes?: unknown[] | null;
  etag: string;
};

export const configFileKey = ["config-file"];

/** Is the config file broken? null for someone who may not see settings */
export function useConfigFile() {
  const can = useCan();
  const query = useQuery({
    queryKey: configFileKey,
    queryFn: ({ signal }) => api.get<ConfigFile>("/config-file", { signal }),
    enabled: can("settings"),
    refetchInterval: 60_000,
  });
  return { ...query, broken: query.data?.valid === false };
}

/** Writes the running settings over the broken file. Ask through useConfirmed */
export const putBack = (etag: string) => api.post<{ status: string; kept_as?: string }>("/config-file/put-back", { etag });

/** "Typing mistake: line 42." or "Wrong value: access.api-keys." */
export function whereBroken(problem: ConfigProblem | null | undefined) {
  if (problem?.line) return `Mistake in line ${problem.line}.`;
  if (problem?.field) return `Wrong value: ${problem.field}.`;
  return "The gateway can't read the file.";
}

/**
 * Not in the gateway yet, see README, "Missing in the gateway". A page leaves
 * out what isn't there.
 */
export type GatewayState = {
  started_at?: string;
  address?: string;
  added_ms_p95?: number;
  latest_version?: string;
  /** all keys at once, null while they work. Missing without the right to see keys */
  paused?: { at: string; by?: string } | null;
};

export function useGateway() {
  return useQuery({
    queryKey: ["gateway"],
    queryFn: ({ signal }) => api.get<GatewayState>("/gateway", { signal }),
    staleTime: 60_000,
    retry: false,
  });
}

/** After a change that can reach more than its own page: reads everything again */
export function useReadAgain() {
  const client = useQueryClient();
  return (...keys: string[]) => (keys.length ? Promise.all(keys.map((key) => client.invalidateQueries({ queryKey: [key] }))) : client.invalidateQueries());
}
