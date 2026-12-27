import type { QueryClient } from "@tanstack/react-query";
import type { ComponentType } from "react";
import type { Act, Area } from "@/api/session";
import type { IconName } from "@/components/icon";
import { type LazyPage, lazyPage } from "@/lib/lazy-page";
import { Skeleton } from "@/components/ui/skeleton";
import { useSlow } from "@/components/ui/states";

export type Place = {
  /** the first part of the address. The page draws everything below it */
  path: string;
  title: string;
  icon: IconName;
  /** the right that shows it, one of them is enough */
  area: Area[];
  /** heading above it in the sidebar */
  group?: string;
  page: LazyPage<object, Parameters<Warm>>;
};

/**
 * A page can export one as `warm`: it asks for what the page shows first. The menu
 * calls it when the pointer comes to its link, so the answer is there with the click.
 * It must ask what the page asks, with the same rights, or the page asks again.
 */
export type Warm = (client: QueryClient, can: (area: Area, act?: Act) => boolean) => void;

// after a reload onto a page, while its code is on its way
function Waiting() {
  return useSlow(true) ? <Skeleton width={180} height={32} /> : null;
}
const lazy = (get: () => Promise<{ default: ComponentType; warm?: Warm }>) => lazyPage(get, <Waiting />);

// The one list of pages: sidebar, search, rights and code splitting come from it
export const places: Place[] = [
  { path: "/", title: "Overview", icon: "home", area: [], page: lazy(() => import("./pages/overview")) },
  { path: "/usage", title: "Usage", icon: "use", area: ["usage"], page: lazy(() => import("./pages/usage")) },
  { path: "/keys", title: "Keys", icon: "key", area: ["keys"], group: "Give access", page: lazy(() => import("./pages/keys")) },
  { path: "/access", title: "Access", icon: "access", area: ["people", "keys"], page: lazy(() => import("./pages/access")) },
  { path: "/accounts", title: "Accounts", icon: "acct", area: ["accounts"], group: "What is connected", page: lazy(() => import("./pages/accounts")) },
  { path: "/models", title: "Models", icon: "model", area: ["accounts"], page: lazy(() => import("./pages/models")) },
  { path: "/prices", title: "Prices", icon: "price", area: ["usage"], page: lazy(() => import("./pages/prices")) },
  { path: "/routing", title: "Routing", icon: "route", area: ["routing"], page: lazy(() => import("./pages/routing")) },
  { path: "/logs", title: "Logs", icon: "log", area: ["logs"], group: "Look back", page: lazy(() => import("./pages/logs")) },
  { path: "/history", title: "History", icon: "hist", area: ["history"], page: lazy(() => import("./pages/history")) },
  { path: "/settings", title: "Settings", icon: "set", area: ["settings"], page: lazy(() => import("./pages/settings")) },
];

/** The page an address belongs to, "/keys/work?tab=1" too */
export function placeAt(address: string) {
  const path = address.replace(/[?#].*$/, "").replace(/\/+$/, "") || "/";
  return places.find((one) => (one.path === "/" ? path === "/" : path === one.path || path.startsWith(`${one.path}/`)));
}

