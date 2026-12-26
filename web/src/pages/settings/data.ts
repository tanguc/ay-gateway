import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, part, send } from "@/api/client";
import { say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { useCan, useMe } from "@/api/session";
import { useConfirmed } from "@/confirm";
import { toast } from "@/lib/toast";
import { type AskSettings, type Preview, type Settings, type Value, valueOf, type Versions } from "./model";

type Asked = { signal: AbortSignal };
export const settingsQuery = { queryKey: ["settings"], queryFn: ({ signal }: Asked) => api.get<Settings>("/settings", { signal }) };
export const versionsQuery = { queryKey: ["config-versions"], queryFn: ({ signal }: Asked) => api.get<Versions>("/config-versions", { signal }) };

export function useSettings() {
  return useQuery(settingsQuery);
}

/** Saves some settings at once, with a way back */
export function useSave() {
  const query = useSettings();
  const readAgain = useReadAgain();
  const confirmed = useConfirmed();
  const [busy, setBusy] = useState(false);
  const post = (values: Record<string, Value>) => confirmed.run(() => api.post("/settings", { values }));
  const save = async (values: Record<string, Value>) => {
    if (busy) return;
    const before = Object.fromEntries(Object.keys(values).map((path) => [path, valueOf(query.data?.settings ?? [], path)!]));
    setBusy(true);
    try {
      if (!(await post(values))) return;
      await readAgain("settings", "config-versions", "history");
      toast({
        text: "Saved",
        undo: async () => {
          if (!(await post(before))) return;
          await readAgain("settings", "config-versions", "history");
          toast("Undone. Everything is as before.");
        },
      });
    } catch (e) {
      toast({ text: say(e), tone: "warn" });
      void readAgain("settings");
    } finally {
      setBusy(false);
    }
  };
  return { save, busy };
}

export function useVersions() {
  return useQuery(versionsQuery);
}

/** What going back would change now. Read again at every look, it is worth nothing later */
export function usePreview(id: string) {
  return useQuery({
    queryKey: ["config-versions", id],
    gcTime: 0,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const answer = await send("GET", `/config-versions/${part(id)}`, undefined, { signal });
      const data = (await answer.json()) as Preview;
      return { ...data, etag: data.etag ?? answer.headers.get("ETag") ?? "" };
    },
  });
}

/** Going back also changes accounts and routing */
export function useMayGoBack() {
  const can = useCan();
  return can("settings", "change") && can("accounts", "change") && can("routing", "change");
}

/** Only an owner chooses who pays for Ask AI */
export function useAskSettings() {
  const me = useMe();
  const may = !!me && (!me.person || me.person.owner);
  return { may, ...useQuery({ queryKey: ["ask", "settings"], queryFn: ({ signal }) => api.get<AskSettings>("/ask/settings", { signal }), enabled: may }) };
}

export function useAskModels(consumer: string) {
  return useQuery({ queryKey: ["ask", "models", consumer], queryFn: ({ signal }) => api.get<{ models: string[] }>("/ask/models", { query: { consumer }, signal }), enabled: !!consumer });
}
