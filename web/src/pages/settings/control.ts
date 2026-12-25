import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";

// Two changes that give away control: opening the gateway, and the admin key

/** requests_only: apps elsewhere get answers with a key, the back office doesn't open there */
export type Open = "yes" | "requests_only" | "no";
export type OtherDevices = {
  /** what is set, and what holds until the next restart */
  open: Open;
  now: Open;
  restart_needed: boolean;
  address: string | null;
  missing: { code: string; message: string }[];
  proxy_here: boolean;
  this_device: "gateway" | "other";
};

export const openRoute = "/settings/other-devices/open";
export const closeRoute = "/settings/other-devices/close";
export const adminKeyRoute = "/settings/admin-key/replace";

export function useOtherDevices() {
  return useQuery({ queryKey: ["settings", "other-devices"], queryFn: ({ signal }) => api.get<OtherDevices>("/settings/other-devices", { signal }) });
}
export function useAdminKey() {
  return useQuery({ queryKey: ["settings", "admin-key"], queryFn: ({ signal }) => api.get<{ replaceable: boolean; reason: string }>("/settings/admin-key", { signal }) });
}

/** The three states in a word. requests_only is how a fresh gateway is, and it is not closed */
export const openWord = { yes: "Open", requests_only: "Open for apps", no: "Closed" } as const;

export const openText = ({ open, proxy_here }: OtherDevices) =>
  open === "yes"
    ? "Apps reach it with a key, and people open this back office with their password. Off closes this back office everywhere but on the gateway's own computer"
    : open === "requests_only"
      ? `Apps on other devices reach it with a key${proxy_here ? ", through the proxy on this machine" : ""}. This back office opens only on the gateway's own computer. On opens it elsewhere too`
      : "Only the machine itself can reach it, apps too";
