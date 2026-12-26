import { keyCode, keyName, noName, shortKeyName } from "@/lib/words";
import { pathName } from "../settings/model";

// What an entry of the history says, from the route that was asked. The gateway
// writes down who asked for what, never the values before and after.

export type Entry = {
  time: string;
  front: string;
  person?: string;
  person_id?: string;
  with_ai?: boolean;
  method: string;
  route: string;
  target?: string;
  detail?: string;
  status: number;
  result: string;
};

export type Topic = "keys" | "accounts" | "people" | "rules";

type Said = [topic: Topic, text: string | ((what: string, detail: string) => string)];

const small = (text: string) => text[0]!.toLowerCase() + text.slice(1);
const flip = (what: string, detail: string) => (detail === "disabled" ? `switched off ${what}` : detail === "enabled" ? `switched on ${what}` : `switched ${what} on or off`);
const after = (detail: string, name: string) => new RegExp(`(?:^| )${name}=(\\S+)`).exec(detail)?.[1];

// changes of the settings that the back office names itself
const named: Record<string, string> = {
  "open to other devices": "opened the gateway to other devices",
  "closed to other devices": "closed the gateway to other devices",
  "ask-ai": "changed Ask AI",
};

// $ stands for what was changed. Below /v8/management, or /admin/api for people
const deeds: Record<string, Said> = {
  "POST /consumers": ["keys", "made the key $"],
  "PUT /consumers/:name/accounts": ["keys", "changed the accounts of $"],
  // of 0.11, where several keys shared accounts by a name
  "PUT /consumers/:name/pool": ["keys", "changed the accounts of $"],
  "PUT /consumers/:name/template": ["keys", (what, detail) => (after(detail, "template") ? `gave ${what} the template ${after(detail, "template")}` : `changed the template of ${what}`)],
  "DELETE /consumers/:name/template": ["keys", "took the template from $"],
  "PATCH /consumers/:name/rules": ["keys", "changed the rules of $"],
  "PUT /consumers/:name/note": ["keys", "changed the note of $"],
  "PUT /consumers/:name/usage-access": ["keys", "changed what $ may see of the usage"],
  "PUT /consumers/:name/users": ["keys", "changed who uses $"],
  "PATCH /consumers/:name/users": ["keys", "changed who uses $"],
  "POST /consumers/:name/undo": ["keys", "took back the last change of $"],
  "POST /consumers/:name/key": ["keys", "renewed $"],
  "DELETE /consumers/:name/overlap": ["keys", "ended the old key of $ early"],
  "DELETE /consumers/:name": ["keys", "revoked $"],
  "POST /unnamed-keys/:fingerprint/consumer": ["keys", "named the key $"],
  "PUT /unnamed-keys/:fingerprint/note": ["keys", "changed what the key $ is called"],
  "DELETE /consumers/:name/counts": ["keys", "set the counts of the limits of $ back to zero"],
  "PUT /unnamed-keys/:fingerprint/usage-access": ["keys", "changed what the key $ may see of its usage"],
  "DELETE /unnamed-keys/:fingerprint": ["keys", "revoked the key without a name $"],
  "POST /key-templates": ["keys", "made the template $"],
  "PATCH /key-templates/:name": ["keys", "changed the template $"],
  "DELETE /key-templates/:name": ["keys", "removed the template $"],
  "POST /pools": ["keys", "made the shared accounts $"],
  "PATCH /pools/:name": ["keys", "changed the shared accounts $"],
  "DELETE /pools/:name": ["keys", "removed the shared accounts $"],
  "POST /pools/:name/undo": ["keys", "took back the last change of the shared accounts $"],
  "PUT /access/pause": ["keys", "paused all keys"],
  "DELETE /access/pause": ["keys", "let all keys go on"],
  "POST /access/rules/start": ["rules", "started the access rules"],

  "POST /credentials": ["accounts", "connected $"],
  "DELETE /credentials": ["accounts", "removed $"],
  "PATCH /credentials/status": ["accounts", flip],
  "PATCH /credentials/fields": ["accounts", "changed the settings of $"],
  "GET /credentials/download": ["accounts", "opened the sign-in file of $"],
  "POST /credentials/verify": ["accounts", "tested $"],
  "POST /credentials/refresh": ["accounts", (what) => (what === "all" ? "renewed the sign-in of every account" : `renewed the sign-in of ${what}`)],
  "POST /oauth/import": ["accounts", "brought in a sign-in from a file"],
  "POST /oauth/siwc/bind": ["accounts", "started a sign-in"],
  "GET /oauth/auth-url": ["accounts", "started a sign-in to $"],
  "POST /oauth/auth-url": ["accounts", "started a sign-in to $"],
  "POST /oauth/callback": ["accounts", "finished a sign-in"],
  "DELETE /oauth/session": ["accounts", "cancelled a sign-in"],
  "PATCH /bought-keys": ["accounts", "changed the bought key $"],
  "POST /routing/cooldown/reset": ["accounts", "let an account that rested go on"],
  "POST /accounts/models/refresh": ["accounts", "asked $ for its models again"],
  "POST /models/refresh": ["accounts", "asked $ for its models again"],
  // what is $: "request" and its id
  "GET /logs/requests/text": ["rules", "read the text of $"],

  "POST /requests/api-call": ["accounts", "sent a request of their own to a provider"],
  "POST /routing/model-definitions/refresh": ["accounts", "asked for the lists of models again"],
  "DELETE /logs": ["rules", "deleted the logs"],
  "POST /usage/import": ["rules", "brought in usage from a file"],
  "PUT /usage/apps/:fingerprint": ["rules", "gave the app $ a name"],
  "DELETE /usage/apps/:fingerprint": ["rules", "took the name of the app $ away"],
  "POST /plugins/store/:id/install": ["rules", "installed the plugin $"],
  "DELETE /plugins/:id": ["rules", "removed the plugin $"],
  "POST /plugins/:id/quota": ["rules", "asked the plugin $ for its limits"],
  "DELETE /plugins/:id/quota": ["rules", "set the limits of the plugin $ back"],

  "PUT /config": ["rules", "replaced the settings"],
  "PATCH /config": ["rules", (what) => (Object.hasOwn(named, what) ? named[what]! : what.startsWith("plugin ") ? `changed the ${what}` : pathName(what) === what ? `changed the setting ${what}` : `changed ${small(pathName(what))}`)],
  "PUT /config.yaml": ["rules", (what) => (what ? `changed ${what} in the settings` : "replaced the settings")],
  "POST /config-file/put-back": ["rules", "put back the running settings"],
  "POST /config-versions/:id/restore": ["rules", "went back to earlier settings"],
  "POST /settings/admin-key/replace": ["rules", "replaced the admin key"],
  "POST /settings/restart": ["rules", "restarted the gateway"],

  "POST /sign-in": ["people", "signed in"],
  "POST /session": ["people", "signed in"],
  "POST /confirm": ["people", "confirmed a change"],
  "POST /join/finish": ["people", "opened a one-time link"],
  "POST /join": ["people", "opened a one-time link"],
  "POST /people/first": ["people", "became the first owner"],
  "POST /people/start-over": ["people", "put the damaged list of people aside"],
  "POST /invites": ["people", (what, detail) => `invited ${what}${role(detail)}`],
  "POST /invites/:id/cancel": ["people", "took back the link of $"],
  "POST /people/:id/link": ["people", "made a link for a new password of $"],
  "PATCH /people/:id": [
    "people",
    (what, detail) => {
      if (/switched off/.test(detail)) return `switched off ${what}`;
      if (/switched on/.test(detail)) return `switched on ${what}`;
      if (/renamed/.test(detail)) return `renamed ${what}`;
      return role(detail) ? `changed the role of ${what}, now${role(detail).slice(3)}` : `changed ${what}`;
    },
  ],
  "POST /people/:id/remove": ["people", "removed $"],
  "POST /people/:id/sessions/end": ["people", "signed $ out everywhere"],
  "POST /people/:id/sessions/:session/end": ["people", "signed $ out on one device"],
  "POST /me/password": ["people", "changed their own password"],
  "POST /me/sessions/end": ["people", "signed out their other devices"],
  "POST /me/sessions/:id/end": ["people", "signed out one of their devices"],
  "POST /me/devices": ["people", "connected a computer"],
  "POST /me/devices/:id/end": ["people", "took one of their computers away"],
  "POST /people/:id/devices/:device/end": ["people", "took a computer of $ away"],
  "POST /devices": ["people", "connected a computer"],
  "POST /roles": ["people", (what) => `made the ${what || "role"}`],
  "PUT /roles/:id": ["people", (what) => `changed the ${what || "role"}`],
  "POST /roles/:id/remove": ["people", (what) => `removed the ${what || "role"}`],
};
// the names of the older API
for (const name of Object.keys(deeds)) {
  if (name.includes(" /credentials")) deeds[name.replace("/credentials", "/auth-files")] = deeds[name]!;
}

const roles: Record<string, string> = { owner: "Owner", admin: "Admin", "key-manager": "Key manager", viewer: "Viewer" };

/** " as Viewer", from "invited, role viewer". A role people made has an id that says nothing */
function role(detail: string) {
  const id = /role (\S+)/.exec(detail)?.[1]?.replace(/,$/, "") ?? "";
  return Object.hasOwn(roles, id) ? ` as ${roles[id]}` : "";
}

export function deed(e: Pick<Entry, "method" | "route" | "target" | "detail">): { topic: Topic; text: string } {
  const detail = e.detail ?? "";
  const route = e.route.replace(/^\/(v\d+\/management|admin\/api)(?=\/)/, "").replace(/^\/observability/, "");
  // the gateway leaves the name of an account out for a role that does not see accounts
  const what = clean(e.target) || (topicOf(route) === "accounts" ? "an account" : "");
  if (/^(password|admin key) refused/.test(detail)) return { topic: "people", text: detail.startsWith("password") ? "tried a wrong password" : "tried a wrong admin key" };
  const name = `${e.method} ${route}`;
  if (Object.hasOwn(deeds, name)) {
    const [topic, text] = deeds[name]!;
    if (typeof text === "function") return { topic, text: text(what, detail).trim() };
    return { topic, text: text.replace("$", () => what).replace("the bought key an account", "a bought key").trim() };
  }
  if (/^\/pools\b/.test(route)) return { topic: "keys", text: `changed the shared accounts ${what}`.trim() };
  // one the page doesn't know yet: say what was asked, not what it means
  return { topic: topicOf(route), text: `used ${name}${what && ` on ${what}`}` };
}

function topicOf(route: string): Topic {
  if (/^\/(consumers|pools|key-templates|unnamed-keys|keys)\b/.test(route)) return "keys";
  if (/^\/(accounts|credentials|auth-files|oauth|providers|bought-keys)\b/.test(route)) return "accounts";
  if (/^\/(people|roles|invites|devices|me|sign-in|session|join)\b/.test(route)) return "people";
  return "rules";
}

function clean(target = "") {
  // a key that is gone has nothing left but its fingerprint
  if (/^unnamed:\w+$/.test(target)) return shortKeyName(target) === noName ? keyCode(target) : keyName(target);
  return target.replace(/^app:/, "").replace(/\.json$/, "");
}

type Actor = { person?: string; with_ai?: boolean; detail?: string };

/** Who it was: a person, or the admin key, which says nothing about who holds it */
export function whoOf(e: Actor) {
  const name = e.person || (/refused from/.test(e.detail ?? "") ? "Somebody" : "Admin key");
  return e.with_ai ? `${name}, with AI` : name;
}

const fronts: Record<string, string> = { web: "In the back office", mcp: "Through MCP", cli: "On the command line", "ay-bar": "In AyBar", api: "Another program" };
export const through = (front: string) => (Object.hasOwn(fronts, front) ? fronts[front]! : front || "Another program");

/** Empty when it went well */
export function outcome(e: Pick<Entry, "status" | "result" | "detail">) {
  if (/refused from/.test(e.detail ?? "") || e.status === 401) return "Refused";
  if (e.status === 403) return "Not allowed";
  return e.result === "ok" ? "" : "Failed";
}

/** The rest of what the gateway wrote down, in words. Empty when the line says it all */
export function detailOf(detail = "") {
  if (!detail || /^(enabled|disabled|(pool|template|usage)=\S*)$/.test(detail)) return "";
  const shown = detail
    .replace(/\brole (owner|admin|key-manager|viewer)\b/g, (_, id: string) => `role ${roles[id]}`)
    .replace(/\brole r-\S+/g, "a role made here")
    .replace(/^unnamed:\w+$/, keyName)
    .replace(/\bchanges=(\d+)/, "$1 changes")
    .replace(/\branks=(\d+) models=(\d+)/, "Order of the keys: $1, models: $2");
  return shown[0]!.toUpperCase() + shown.slice(1);
}

const asked: Record<string, string> = {
  made: "make", changed: "change", gave: "give", took: "take", renewed: "renew", revoked: "revoke", named: "name", renamed: "rename", removed: "remove", paused: "pause", let: "let",
  started: "start", connected: "connect", switched: "switch", opened: "open", tested: "test", finished: "finish", cancelled: "cancel", put: "put", went: "go", replaced: "replace",
  signed: "sign", confirmed: "confirm", became: "become", invited: "invite", used: "use",
};

/** "tried to pause old-laptop", for what was not done */
export function triedTo(text: string) {
  const [first = "", ...rest] = text.split(" ");
  return Object.hasOwn(asked, first) ? ["tried to", asked[first], ...rest].join(" ") : text;
}

export type Line = Entry & { id: string; who: string; text: string; topic: Topic; bad: string; times: number };

/** Newest first. The same refusal again and again is one line with its number */
export function linesOf(entries: Entry[]): Line[] {
  const out: Line[] = [];
  const sorted = [...entries].sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  for (const [i, e] of sorted.entries()) {
    const { topic, text } = deed(e);
    const bad = outcome(e);
    const line = { ...e, topic, text: bad ? triedTo(text) : text, id: `${e.time}-${sorted.length - i}`, who: whoOf(e), bad, times: 1 };
    const last = out.at(-1);
    if (line.bad && last && last.bad === line.bad && last.who === line.who && last.text === line.text && last.detail === line.detail && Date.parse(last.time) - Date.parse(line.time) < 3600_000) last.times++;
    else out.push(line);
  }
  return out;
}

/** As a sheet of numbers takes it. A text that starts like a formula gets a quote in front */
export function csv(rows: string[][]) {
  const cell = (text: string) => {
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  return `${rows.map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
}
