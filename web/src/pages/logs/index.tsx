import { useSearchParams } from "wouter";
import { Tabs } from "@/components/ui/choice";
import { Page } from "@/shell/page";
import { Requests } from "./requests";
import { Says } from "./says";
import "./logs.css";

const tabs = [
  { value: "requests" as const, label: "Requests" },
  { value: "gateway" as const, label: "What the gateway says" },
];

export default function LogsPage() {
  const [query, setQuery] = useSearchParams();
  const tab = query.get("tab") === "gateway" ? "gateway" : "requests";
  return (
    <Page title="Logs">
      <Tabs label="Logs" value={tab} items={tabs} onChange={(to) => setQuery(to === "gateway" ? { tab: to } : {}, { replace: true })} />
      {tab === "gateway" ? <Says /> : <Requests />}
    </Page>
  );
}
