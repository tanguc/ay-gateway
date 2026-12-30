import { Redirect, useLocation, useSearchParams } from "wouter";
import { useReadsNames } from "@/api/session";
import { Tabs } from "@/components/ui/choice";
import { Page } from "@/shell/page";
import { Limits } from "./limits";
import { LiveView } from "./live";
import { type Change, readView } from "./logic";
import { Tokens } from "./tokens";
import { WorkingTime } from "./work";
import "./usage.css";

const tabs = [
  { value: "tokens", label: "Tokens and requests" },
  { value: "work", label: "Working time" },
  { value: "limits", label: "Limits" },
] as const;
type Tab = (typeof tabs)[number]["value"];

export default function UsagePage() {
  const [path] = useLocation();
  const [query, setQuery] = useSearchParams();
  // the address other pages link to
  if (path === "/usage/live") return <Redirect to="/usage?tab=live" replace />;
  if (path !== "/usage") return <Redirect to="/usage" replace />;

  const change: Change = (patch) =>
    setQuery((now) => {
      const next = new URLSearchParams(now);
      for (const [name, value] of Object.entries(patch)) value ? next.set(name, value) : next.delete(name);
      return next;
    });
  const asked = query.get("tab");
  const live = asked === "live";
  const tab: Tab = asked === "work" || asked === "limits" ? asked : "tokens";
  const view = readView(query, useReadsNames());
  return (
    <Page title="Usage">
      <Tabs label="Usage" value={tab} items={[...tabs]} onChange={(to) => change({ tab: to === "tokens" ? "" : to, day: "", zoom: "" })} />
      {live ? <LiveView chart={query.get("chart") === "flow" ? "flow" : "lanes"} change={change} /> : tab === "work" ? <WorkingTime view={view} change={change} /> : tab === "limits" ? <Limits /> : <Tokens view={view} change={change} />}
    </Page>
  );
}
