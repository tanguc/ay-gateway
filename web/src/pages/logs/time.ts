import { dayName } from "@/lib/format";

/** The log has the local time of the gateway, without its zone: 16:19:04, or 23 Dec 16:19 */
export function timeOf(time: string, today: string): string {
  const [day = "", clock = ""] = time.split("T");
  return day === today || !clock ? clock || time : `${dayName(day)} ${clock.slice(0, 5)}`;
}
