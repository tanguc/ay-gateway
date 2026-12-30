import { Segmented } from "@/components/ui/choice";
import type { Change } from "./logic";

const names = { live: "Live", "1": "Today", "7": "7 days", "30": "30 days", "90": "90 days" };
type Period = keyof typeof names;

/** Live, Today, 7 days ... Working time has no live view */
export function PeriodPick({ value, live, change }: { value: string; live?: boolean; change: Change }) {
  const all = (["live", "1", "7", "30", "90"] as Period[]).filter((one) => live || one !== "live");
  return (
    <Segmented
      label="Period"
      value={value as Period}
      items={all.map((one) => ({ value: one, label: names[one] }))}
      onChange={(to) => change({ day: "", zoom: "", ...(to === "live" ? { tab: "live" } : { days: to === "30" ? "" : to, ...(live && { tab: "" }) }) })}
    />
  );
}
