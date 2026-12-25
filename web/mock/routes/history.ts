import { now, type Routes } from "../lib";

const at = (day: string, time: string) => `${day}T${time}:00+01:00`;
const alex = { person: "Alex", person_id: "5f0c" };
const robin = { person: "Robin", person_id: "3d44" };
const sam = { person: "Sam", person_id: "7a1b" };
const v8 = "/v8/management";
const page = "/admin/api";
type Row = [time: string, who: object, method: string, route: string, target: string, detail?: string, status?: number, front?: string];

const rows: Row[] = [
  [at("2026-12-24", "13:05"), alex, "PATCH", `${v8}/credentials/status`, "copilot-work.json", "disabled"],
  [at("2026-12-24", "12:44"), alex, "POST", `${v8}/consumers/:name/key`, "laptop"],
  [at("2026-12-24", "11:20"), { ...alex, with_ai: true }, "PUT", `${v8}/consumers/:name/accounts`, "docs-search"],
  [at("2026-12-24", "09:14"), {}, "POST", `${page}/session`, "", "admin key refused from 192.0.2.7", 403],
  [at("2026-12-24", "09:13"), {}, "POST", `${page}/session`, "", "admin key refused from 192.0.2.7", 403],
  [at("2026-12-23", "18:02"), robin, "PATCH", `${v8}/consumers/:name/rules`, "client-demo"],
  [at("2026-12-23", "17:58"), sam, "PUT", `${v8}/consumers/:name/accounts`, "photo-tagger", "", 403],
  [at("2026-12-23", "11:30"), alex, "POST", `${page}/invites`, "Lee", "invited, role viewer"],
  [at("2026-12-12", "20:41"), {}, "PATCH", `${v8}/consumers/:name/rules`, "old-laptop", "", 200, "mcp"],
  [at("2026-12-12", "20:12"), alex, "PATCH", `${v8}/config`, "routing.strategy"],
  [at("2026-12-11", "10:05"), robin, "POST", `${v8}/consumers`, "docs-search"],
  [at("2026-12-11", "09:50"), {}, "PATCH", `${v8}/bought-keys`, "acme-ai", "ranks=2 models=1", 200, "cli"],
  [at("2026-12-03", "15:20"), alex, "PUT", `${v8}/consumers/:name/pool`, "client-demo", "pool=client"],
  [at("2026-11-20", "15:20"), sam, "POST", `${v8}/consumers`, "photo-tagger"],
  [at("2026-11-19", "15:20"), sam, "POST", `${v8}/consumers`, "family-app"],
];

export const routes: Routes = {
  "GET /audit": ({ flags, query }) => {
    if (flags.has("empty")) return { enabled: true, missed: 0, entries: [] };
    if (flags.has("nohistory")) return { enabled: false, missed: 0, entries: [] };
    const entries = rows.map(([time, who, method, route, target, detail = "", status = 200, front = "web"]) => ({ time, front, ...who, method, route, target, detail, status, result: status === 200 ? "ok" : "failed" }));
    if (flags.has("many")) {
      for (let i = 0; i < 1000; i++) {
        entries.push({ ...entries[i % 7]!, time: new Date(now().getTime() - (30 * 24 + i) * 3600_000).toISOString(), target: i % 3 ? `app-${i}` : `a-very-long-name-of-a-key-that-goes-on-and-on-${i}-<b>&amp;` });
      }
    }
    return { enabled: true, missed: flags.has("missed") ? 2 : 0, entries: entries.slice(0, Number(query.get("limit")) || 100) };
  },
};
