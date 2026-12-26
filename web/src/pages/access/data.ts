import { useQuery } from "@tanstack/react-query";
import { api, part } from "@/api/client";
import { type Account, useAccounts } from "@/api/accounts";
import { useCan, useMe } from "@/api/session";
import { useMemo } from "react";
import { type People, reachables, type Roles, type Someone } from "./model";

type Asked = { signal: AbortSignal };
export const peopleQuery = { queryKey: ["people"], queryFn: ({ signal }: Asked) => api.get<People>("/people", { signal }) };
export const rolesQuery = { queryKey: ["roles"], queryFn: ({ signal }: Asked) => api.get<Roles>("/roles", { signal }) };

export function usePeople(enabled = true) {
  return useQuery({ ...peopleQuery, enabled });
}

/** One person with the keys they were shown */
export function usePerson(id: string, enabled = true) {
  return useQuery({ queryKey: ["people", id], queryFn: ({ signal }) => api.get<Someone>(`/people/${part(id)}`, { signal }), enabled });
}

/** Oneself, for everybody. The admin key is nobody */
export function useOwnPerson(enabled = true) {
  const me = useMe();
  return useQuery({ queryKey: ["me"], queryFn: ({ signal }) => api.get<Someone>("/me", { signal }), enabled: enabled && !!me?.person });
}

export function useRoles(enabled = true) {
  return useQuery({ ...rolesQuery, enabled });
}

const none: Account[] = [];

/** The accounts as something that can be given, by their ids */
export function useReachables() {
  const can = useCan();
  const query = useAccounts(can("accounts"));
  const all = useMemo(() => reachables(query.data ?? none), [query.data]);
  return { ...query, all, may: can("accounts") };
}
