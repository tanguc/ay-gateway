import path from "node:path";
import { type Ctx, type Handler, now, readsNames, Refusal, type Routes, seesNoAccounts, wantsConfirm } from "./lib";
import { withoutAccounts } from "./unnamed";

// A gateway that isn't one: answers the API of the back office with made-up
// data. It also serves the built page with the headers of the real gateway.
// What a browser sees is chosen with a cookie, `mock=bad,viewer`:
//   down, slow            no answer, a late one
//   empty, fine           nothing connected yet, nothing needs anybody
//   bad, open, off        broken config file, access rules stopped, nobody gets in
//   manager, viewer       another role (an owner otherwise), adminkey: signed in with it
//   deputy                a role with every right, held by somebody who is no owner
//   recruiter             a role for people and keys that does not see the accounts
//   auditor               a role that reads keys, usage, routing, logs and the history, and does not see the accounts
//   reader                the same role with the names of accounts: usage, logs and the history say which account, keys say how many
//   out, first            signed out, first start
//   linux                 the gateway runs on a Linux server
//   blocked:<code>        /entry refuses with this code
//   always                every change is confirmed, as with management.confirm-changes: always
//   host                  the gateway does not know the name in the address: 421 for everything
//   askon                 Ask AI answers with the key family-app, so that key is for owners
// The route files name more. All of them hold the same keys and accounts, from data.ts.

const password = "example-password";
const adminKey = "example-admin-key";

const routes: { method: string; parts: string[]; name: string; run: Handler }[] = [];
for (const file of new Bun.Glob("*.ts").scanSync(path.join(import.meta.dir, "routes"))) {
  const { routes: some } = (await import(`./routes/${file}`)) as { routes: Routes };
  for (const [name, run] of Object.entries(some)) {
    const [method = "", where = ""] = name.split(" ");
    routes.push({ method, parts: where.split("/"), name, run });
  }
}
// a fixed name wins over a :param
routes.sort((a, b) => a.parts.filter((p) => p[0] === ":").length - b.parts.filter((p) => p[0] === ":").length);

const see = ["see"];
const roles = {
  owner: { id: "5f0c", name: "Alex", role: "owner", role_name: "Owner", owner: true, rights: {}, accounts: null },
  manager: { id: "7a1b", name: "Sam", role: "manager", role_name: "Key manager", owner: false, rights: { usage: see, keys: ["see", "change", "remove"], accounts: ["see", "change"], ask: ["use"] }, accounts: null },
  viewer: { id: "9c2d", name: "Lee", role: "viewer", role_name: "Viewer", owner: false, rights: { usage: see, logs: see, accounts: ["names"] }, accounts: null },
  recruiter: { id: "6b5a", name: "Pat", role: "r-2c4d", role_name: "People and keys", owner: false, rights: { keys: ["see", "change", "remove"], people: ["see", "change"] }, accounts: null },
  auditor: { id: "8e7f", name: "Kit", role: "r-5a6b", role_name: "Auditor", owner: false, rights: { usage: see, keys: ["see", "change", "remove"], routing: see, logs: see, texts: see, history: see }, accounts: null },
  reader: { id: "3c9d", name: "Jo", role: "r-7c8d", role_name: "Reader", owner: false, rights: { usage: see, keys: ["see", "change", "remove"], accounts: ["names"], routing: see, logs: see, texts: see, history: see }, accounts: null },
  deputy: {
    id: "4d3e",
    name: "Noor",
    role: "r-9f8e",
    role_name: "Deputy",
    owner: false,
    rights: { usage: see, keys: ["see", "change", "remove"], accounts: ["see", "change", "remove"], routing: ["see", "change"], logs: see, texts: see, history: see, people: ["see", "change", "remove"], settings: ["see", "change"], ask: ["use"] },
    accounts: null,
  },
};

// kept in the cookie, so two browsers at once do not use up each other's
const confirmFlag = (action: string) => `ok:${Bun.hash(action).toString(36)}`;
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
const no = (status: number, error: string, message = error, more = {}) => json({ error, message, ...more }, status);

function who(flags: Set<string>) {
  const role = flags.has("viewer") ? "viewer" : flags.has("manager") ? "manager" : flags.has("deputy") ? "deputy" : flags.has("recruiter") ? "recruiter" : flags.has("auditor") ? "auditor" : flags.has("reader") ? "reader" : "owner";
  return { version: "1.9.2", idle_minutes: 10_080, ...(!flags.has("adminkey") && { person: { ...roles[role], session: "91ab" } }) };
}

async function answer(req: Request, url: URL, flags: Set<string>): Promise<Response> {
  const where = url.pathname.slice("/admin/api".length);
  const name = `${req.method} ${where}`;
  // whatever the page sends
  const body: any = req.method === "GET" || req.method === "DELETE" ? {} : await req.json().catch(() => ({}));
  if (flags.has("down")) return new Response("Bad Gateway", { status: 502 });
  if (flags.has("host")) return no(421, "unknown_host", `This gateway does not answer under the name "${url.hostname}". Add it to management.hosts in config.yaml, or open the back office by its IP address.`);
  if (flags.has("slow")) await Bun.sleep(3000);
  const signedIn = (more = {}) => {
    flags.delete("out");
    flags.delete("first");
    return json({ token: "mock", ...who(flags), ...more });
  };
  const code = [...flags].find((f) => f.startsWith("blocked:"))?.slice(8);

  switch (name) {
    case "GET /entry":
      if (code) return no(403, code);
      return json({ people: !flags.has("first"), damaged: flags.has("damaged"), without_password: false, admin_key: !flags.has("away"), system: flags.has("away") ? undefined : flags.has("linux") ? "linux" : "darwin", places: [{ origin: "http://localhost:8317" }, ...(flags.has("tunnel") ? [{ origin: "https://ay.example.com" }] : [])] });
    case "POST /sign-in":
      if (body.password === "locked") return no(429, "locked", "Too many wrong passwords.", { retry_after: 1500 });
      return body.password === password ? signedIn() : no(403, "wrong_password", "The name or the password is wrong.");
    case "POST /session":
      if (body.key !== adminKey) return no(403, "wrong_key", "That is not the admin key. After 5 wrong tries, admin access from this machine stops for 30 minutes.");
      if (!flags.has("first")) flags.add("adminkey");
      return flags.has("first") ? json({ token: "mock", version: "1.9.2", idle_minutes: 30 }) : signedIn();
    case "POST /people/first":
      flags.delete("adminkey");
      return body.password?.length >= 12 ? signedIn() : no(400, "invalid_password");
    case "POST /join": {
      if (body.link === "over") return no(403, "link_over");
      const reset = body.link === "reset";
      return json({ kind: reset ? "password" : "invite", name: reset ? "Kim" : "Lee", role_name: "Viewer", expires: new Date(now().getTime() + 23 * 3600_000).toISOString() });
    }
    case "POST /join/finish":
      if (!(body.password?.length >= 12)) return no(400, "invalid_password");
      flags.add("viewer");
      return signedIn();
  }

  if (flags.has("out") || flags.has("first") || req.headers.get("X-Ay-Admin-Token") !== "mock") return no(401, "signed_out", "You are signed out.");
  if (name === "GET /session") return json(who(flags));
  if (name === "DELETE /session") {
    flags.delete("adminkey");
    return json({ status: "ok" });
  }
  const by = flags.has("adminkey") ? "admin_key" : "password";
  if (name === "POST /confirm") {
    if (body[by] === "locked") return no(429, "locked", "Too many wrong tries.", { retry_after: 1500 });
    if (body[by] !== (by === "password" ? password : adminKey)) return no(403, by === "password" ? "wrong_password" : "wrong_key");
    flags.add(confirmFlag(body.action));
    return json({ status: "ok", action: body.action, seconds: 120 });
  }

  const parts = where.split("/");
  const hit = routes.find((r) => r.method === req.method && r.parts.length === parts.length && r.parts.every((p, i) => p[0] === ":" || p === parts[i]));
  if (!hit) return new Response("404 page not found", { status: 404 });
  const params = Object.fromEntries(hit.parts.flatMap((p, i) => (p[0] === ":" ? [[p.slice(1), decodeURIComponent(parts[i]!)]] : [])));
  const ctx: Ctx = { params, query: url.searchParams, body, flags, now: now() };
  if (wantsConfirm(hit.run, ctx) && !flags.delete(confirmFlag(name))) return no(403, "confirm_needed", "Confirm this.", { action: name, with: by });
  const out = await hit.run(ctx);
  if (out instanceof Response) return out;
  if (out instanceof Refusal) return json(out.body, out.status);
  return json(!seesNoAccounts(flags) || !out || typeof out !== "object" || Array.isArray(out) ? out : withoutAccounts(hit.name, out as Record<string, any>, readsNames(flags)));
}

const built = path.resolve(import.meta.dir, "../../internal/adminpage/web2");
// as in internal/adminpage/page.go
const policy =
  "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'";

async function page(url: URL) {
  const headers = { "Content-Security-Policy": policy, "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
  const file = /^\/admin\/assets\/([\w.-]+)$/.exec(url.pathname)?.[1];
  if (file) {
    const asset = Bun.file(path.join(built, "assets", file));
    return (await asset.exists()) ? new Response(asset, { headers }) : new Response(null, { status: 404 });
  }
  const depth = url.pathname.split("/").length - 2;
  const html = await Bun.file(path.join(built, "index.html")).text();
  const to = depth ? "../".repeat(depth - 1) || "./" : "admin/";
  return new Response(html.replaceAll('"./assets/', `"${to}assets/`), { headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } });
}

export function start(port: number) {
  return Bun.serve({
    port,
    hostname: "127.0.0.1",
    idleTimeout: 0,
    async fetch(req) {
      const url = new URL(req.url);
      if (!/^\/admin(\/|$)/.test(url.pathname)) return new Response(null, { status: 404 });
      if (!url.pathname.startsWith("/admin/api/")) return page(url);
      const cookie = /(?:^|; )mock=([^;]*)/.exec(req.headers.get("Cookie") ?? "")?.[1] ?? "";
      const flags = new Set(decodeURIComponent(cookie).split(",").filter(Boolean));
      const res = await answer(req, url, flags);
      const next = [...flags].join(",");
      if (next !== decodeURIComponent(cookie)) res.headers.append("Set-Cookie", `mock=${next}; Path=/admin`);
      return res;
    },
  });
}

if (import.meta.main) console.log(`mock gateway on ${start(Number(process.env.MOCK_PORT) || 8399).url}admin, password "${password}", admin key "${adminKey}"`);
