import { useQuery } from "@tanstack/react-query";
import { store } from "@/lib/store";
import { api, part } from "./client";
import { useMe } from "./session";

// The computers of a person: ay on them gets the keys of that person by itself

export type Waiting = { key: string; change: "new" | "renewed" | "changed" | "gone" };
export type Computer = {
  id: string;
  name: string;
  created: string;
  last_seen: string | null;
  /** what it has not got yet */
  waiting: Waiting[] | null;
};

/** One's own. The admin key is nobody and has none */
export function useComputers(enabled = true) {
  const me = useMe();
  return useQuery({
    queryKey: ["computers"],
    queryFn: ({ signal }) => api.get<{ devices: Computer[] | null }>("/me/devices", { signal }).then((a) => a.devices ?? []),
    enabled: enabled && !!me?.person,
    // what waits goes away by itself, when the computer asks the next time
    refetchInterval: 30_000,
  });
}

export const askingComputer = (code: string) => api.get<{ name: string }>(`/me/devices/code/${part(code)}`);
export const connectComputer = (code: string) => api.post("/me/devices", { code });
export const takeComputer = (id: string, person?: string) => api.post(person ? `/people/${part(person)}/devices/${part(id)}/end` : `/me/devices/${part(id)}/end`);

const changes: Record<string, string> = { new: "new", renewed: "renewed", changed: "changed", gone: "taken away" };

/** "claude-gmail: new, work: renewed" */
export const waitingText = (waiting: Waiting[] | null | undefined) => (waiting ?? []).map((one) => `${one.key}: ${Object.hasOwn(changes, one.change) ? changes[one.change] : "changed"}`).join(", ");

/** What somebody typed as the code of a computer, "" when it can't be one */
export function codeFrom(text: string) {
  const plain = text.toUpperCase().replace(/[\s-]/g, "");
  return /^[A-Z0-9]{8}$/.test(plain) ? `${plain.slice(0, 4)}-${plain.slice(4)}` : "";
}

/** The code of an address like #device=ABCD-EFGH, kept while somebody signs in. Never in storage */
export const askedCode = store("");
export const codeIn = (hash: string) => {
  const found = /^#device=(.+)$/.exec(hash)?.[1];
  if (!found) return "";
  try {
    return codeFrom(decodeURIComponent(found));
  } catch {
    return "";
  }
};
