import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCan } from "./session";
import { api, often } from "./client";

export type ConfigProblem = { line?: number; field?: string; reason?: string };
export type ConfigFile = {
  valid: boolean;
  problem?: ConfigProblem | null;
  /** what putting back would change. null when the file can't be read at all */
  changes?: unknown[] | null;
  /** why the running settings can't be put back, when they can't */
  refused?: { code: string; message: string } | null;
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
export const putBack = (etag: string) => api.post<{ status: string; kept_as?: string | null }>("/config-file/put-back", { etag });

/** "Typing mistake: line 42." or "Wrong value: access.api-keys." */
export function whereBroken(problem: ConfigProblem | null | undefined) {
  if (problem?.line) return `Mistake in line ${problem.line}.`;
  if (problem?.field) return `Wrong value: ${problem.field}.`;
  return "The gateway can't read the file.";
}

/** The access rules. off: every key reaches every account. closed, refused: every request is refused */
export type Rules = {
  state: "running" | "off" | "closed" | "refused" | "not_set_up";
  required?: boolean;
  /** since when they don't run. Missing while they do */
  since?: string;
  /** false: it was so when the gateway started, and may be older */
  since_exact?: boolean;
  unchecked_requests?: number;
  can_start?: boolean;
  cannot_start?: string;
};

/** A page leaves out what isn't there: rules, paused and keys need the right to see keys */
export type GatewayState = {
  started_at?: string;
  address?: string;
  added_ms_p95?: number;
  rules?: Rules;
  /** all keys at once, null while they work */
  paused?: { at: string; by?: string } | null;
};

export const startRules = () => api.post<{ status: string; rules?: Rules }>("/rules/start", {});
export const pauseAllKeys = () => api.post<{ status: string }>("/keys/pause-all", {});
export const resumeAllKeys = () => api.post<{ status: string }>("/keys/resume-all", {});

export function useGateway() {
  return useQuery({
    queryKey: ["gateway"],
    queryFn: ({ signal }) => api.get<GatewayState>("/gateway", { signal }),
    refetchInterval: often,
    retry: false,
  });
}

/** After a change that can reach more than its own page: reads everything again */
export function useReadAgain() {
  const client = useQueryClient();
  return (...keys: string[]) => (keys.length ? Promise.all(keys.map((key) => client.invalidateQueries({ queryKey: [key] }))) : client.invalidateQueries());
}
