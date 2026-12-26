import { expect, test } from "bun:test";
import { csv, deed, detailOf, type Entry, linesOf, outcome, triedTo, whoOf } from "./words";

const entry = (more: Partial<Entry>): Entry => ({ time: "2026-01-02T10:00:00Z", front: "web", method: "POST", route: "/v8/management/consumers", target: "laptop", status: 200, result: "ok", ...more });

test("says what was done", () => {
  expect(deed(entry({}))).toEqual({ topic: "keys", text: "made the key laptop" });
  expect(deed(entry({ method: "PATCH", route: "/v8/management/credentials/status", target: "acme.json", detail: "disabled" }))).toEqual({ topic: "accounts", text: "switched off acme" });
  expect(deed(entry({ method: "PATCH", route: "/v0/management/auth-files/status", target: "acme.json", detail: "enabled" })).text).toBe("switched on acme");
  expect(deed(entry({ route: "/admin/api/invites", target: "Lee", detail: "invited, role viewer" })).text).toBe("invited Lee as Viewer");
  expect(deed(entry({ method: "PATCH", route: "/admin/api/people/:id", target: "Sam", detail: "role key-manager for 2 accounts" })).text).toBe("changed the role of Sam, now Key manager");
  expect(deed(entry({ method: "PATCH", route: "/admin/api/people/:id", target: "Sam", detail: "role r-12ab" })).text).toBe("changed Sam");
  expect(deed(entry({ method: "PUT", route: "/v8/management/consumers/:name/pool", detail: "pool=work" })).text).toBe("changed the accounts of laptop");
});

test("old entries of accounts that keys shared by a name say it without that word", () => {
  const all = [["POST", "/pools"], ["PATCH", "/pools/:name"], ["DELETE", "/pools/:name"], ["POST", "/pools/:name/undo"], ["POST", "/pools/:name/later"]].map(([method, route]) => deed(entry({ method, route: `/v8/management${route}`, target: "work" })));
  expect(all.map((one) => one.text)).toEqual([
    "made the shared accounts work",
    "changed the shared accounts work",
    "removed the shared accounts work",
    "took back the last change of the shared accounts work",
    "changed the shared accounts work",
  ]);
  expect(all.every((one) => one.topic === "keys")).toBe(true);
  expect(detailOf("pool=work")).toBe("");
});

test("people of keys and their computers", () => {
  const said = (method: string, route: string, target = "") => deed(entry({ method, route, target }));
  expect(said("PATCH", "/v8/management/consumers/:name/users", "laptop")).toEqual({ topic: "keys", text: "changed who uses laptop" });
  expect(said("POST", "/admin/api/me/devices")).toEqual({ topic: "people", text: "connected a computer" });
  expect(said("POST", "/admin/api/me/devices/:id/end").text).toBe("took one of their computers away");
  expect(said("POST", "/admin/api/people/:id/devices/:device/end", "Ada").text).toBe("took a computer of Ada away");
});

test("a setting has a name", () => {
  const change = { method: "PATCH", route: "/v8/management/config" };
  expect(deed(entry({ ...change, target: "routing.strategy" })).text).toBe("changed how accounts take turns");
  expect(deed(entry({ ...change, target: "something.new" })).text).toBe("changed the setting something.new");
  expect(deed(entry({ ...change, target: "" })).text).toBe("changed the setting");
});

test("every change the gateway offers has words of its own", async () => {
  const routes = await Bun.file(new URL("../../../../internal/api/server_management_v8.go", import.meta.url)).text();
  const all = [...routes.matchAll(/v8\.(POST|PUT|PATCH|DELETE)\("([^"]+)"/g)];
  expect(all.length).toBeGreaterThan(50);
  expect(all.map(([, method, path]) => deed(entry({ method, route: `/v8/management${path}`, target: "x" })).text).filter((text) => text.startsWith("used "))).toEqual([]);
});

test("apps and accounts by name", () => {
  expect(deed(entry({ method: "PUT", route: "/v8/management/observability/usage/apps/:fingerprint", target: "app:0a1b2c3d" })).text).toBe("gave the app 0a1b2c3d a name");
  expect(deed(entry({ route: "/v8/management/credentials/refresh", target: "all" })).text).toBe("renewed the sign-in of every account");
});

test("a route the page doesn't know keeps its own name", () => {
  expect(deed(entry({ route: "/v8/management/something/new", target: "" }))).toEqual({ topic: "rules", text: "used POST /something/new" });
});

test("a name is never read as a pattern", () => {
  expect(deed(entry({ target: "$& $1" })).text).toBe("made the key $& $1");
});

test("who and how it ended", () => {
  expect(whoOf({ person: "Ada", with_ai: true })).toBe("Ada, with AI");
  expect(whoOf({})).toBe("Admin key");
  expect(whoOf({ detail: "password refused from 192.0.2.7" })).toBe("Somebody");
  expect(outcome({ status: 403, result: "failed", detail: "admin key refused from 192.0.2.7" })).toBe("Refused");
  expect(outcome({ status: 403, result: "failed" })).toBe("Not allowed");
  expect(outcome({ status: 409, result: "failed" })).toBe("Failed");
  expect(outcome({ status: 200, result: "ok" })).toBe("");
});

test("what was not done reads so", () => {
  expect(triedTo("gave laptop the template team")).toBe("tried to give laptop the template team");
  expect(triedTo("tried a wrong password")).toBe("tried a wrong password");
});

test("details in words", () => {
  expect(detailOf("enabled")).toBe("");
  expect(detailOf("invited, role key-manager for 2 accounts")).toBe("Invited, role Key manager for 2 accounts");
  expect(detailOf("ranks=2 models=1")).toBe("Order of the keys: 2, models: 1");
});

test("the same refusal is one line, newest first", () => {
  const no = { detail: "admin key refused from 192.0.2.7", status: 403, result: "failed", route: "/admin/api/session", target: "" };
  const lines = linesOf([entry({ time: "2026-01-02T09:00:00Z" }), entry({ ...no, time: "2026-01-02T10:00:00Z" }), entry({ ...no, time: "2026-01-02T10:01:00Z" }), entry({ time: "2026-01-02T09:00:00Z" })]);
  expect(lines.map((l) => [l.text, l.times])).toEqual([
    ["tried a wrong admin key", 2],
    ["made the key laptop", 1],
    ["made the key laptop", 1],
  ]);
  expect(new Set(lines.map((l) => l.id)).size).toBe(3);
});

test("a file that a spreadsheet opens safely", () => {
  expect(csv([["a", 'say "hi", you'], ["=1+1", "-x"]])).toBe('a,"say ""hi"", you"\r\n\'=1+1,\'-x\r\n');
});

test("without the name of an account a line still says what was done", () => {
  // as the gateway answers for a role that does not see accounts
  const blank = (method: string, route: string, detail = "") => deed({ method, route: `/v8/management${route}`, target: "", detail }).text;
  expect(blank("PATCH", "/credentials/status", "disabled")).toBe("switched off an account");
  expect(blank("DELETE", "/credentials")).toBe("removed an account");
  expect(blank("PATCH", "/bought-keys", "ranks=2 models=1")).toBe("changed a bought key");
  // a key without a target stays as it was
  expect(blank("POST", "/consumers")).toBe("made the key");
});
