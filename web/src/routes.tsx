import { type ComponentType, lazy, type LazyExoticComponent } from "react";
import type { Area } from "@/api/session";
import type { IconName } from "@/components/icon";

export type Place = {
  /** the first part of the address. The page draws everything below it */
  path: string;
  title: string;
  icon: IconName;
  /** the right that shows it, one of them is enough */
  area: Area[];
  /** heading above it in the sidebar */
  group?: string;
  page: LazyExoticComponent<ComponentType>;
};

// The one list of pages: sidebar, search, rights and code splitting come from it
export const places: Place[] = [
  { path: "/", title: "Overview", icon: "home", area: [], page: lazy(() => import("./pages/overview")) },
  { path: "/usage", title: "Usage", icon: "use", area: ["usage"], page: lazy(() => import("./pages/usage")) },
  { path: "/keys", title: "Keys", icon: "key", area: ["keys"], group: "Give access", page: lazy(() => import("./pages/keys")) },
  { path: "/access", title: "Access", icon: "access", area: ["people", "keys"], page: lazy(() => import("./pages/access")) },
  { path: "/accounts", title: "Accounts", icon: "acct", area: ["accounts"], group: "What is connected", page: lazy(() => import("./pages/accounts")) },
  { path: "/pools", title: "Pools", icon: "pool", area: ["keys"], page: lazy(() => import("./pages/pools")) },
  { path: "/models", title: "Models", icon: "model", area: ["accounts", "keys"], page: lazy(() => import("./pages/models")) },
  { path: "/routing", title: "Routing", icon: "route", area: ["routing"], page: lazy(() => import("./pages/routing")) },
  { path: "/logs", title: "Logs", icon: "log", area: ["logs"], group: "Look back", page: lazy(() => import("./pages/logs")) },
  { path: "/history", title: "History", icon: "hist", area: ["history"], page: lazy(() => import("./pages/history")) },
  { path: "/settings", title: "Settings", icon: "set", area: ["settings"], page: lazy(() => import("./pages/settings")) },
];
