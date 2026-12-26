import { fingerprintOf, keys } from "../data";
import { ago, ahead, asks, type Ctx, type Handler, perBrowser, refuse, type Routes } from "../lib";

const day = 24 * 60;
const see = ["see"];
const all = ["see", "change", "remove"];

type Role = { id: string; name: string; built_in: boolean; rights: Record<string, string[]> };
const areas = [
  { area: "usage", acts: see },
  { area: "keys", acts: all },
  { area: "accounts", acts: ["names", ...all] },
  { area: "routing", acts: ["see", "change"] },
  { area: "logs", acts: see },
  { area: "texts", acts: see },
  { area: "history", acts: see },
  { area: "people", acts: all },
  { area: "settings", acts: ["see", "change"] },
  { area: "ask", acts: ["use"] },
];
const roles: Role[] = [
  { id: "owner", name: "Owner", built_in: true, rights: Object.fromEntries(areas.map((one) => [one.area, one.acts.filter((act) => act !== "names")])) },
  { id: "admin", name: "Admin", built_in: true, rights: { usage: see, keys: all, accounts: all, routing: ["see", "change"], logs: see, texts: see, history: see, ask: ["use"] } },
  { id: "key-manager", name: "Key manager", built_in: true, rights: { keys: all, ask: ["use"] } },
  { id: "viewer", name: "Viewer", built_in: true, rights: { usage: see, logs: see, accounts: ["names"] } },
];
const own: Role = { id: "r-1a2b", name: "Accountant", built_in: false, rights: { usage: see, accounts: see } };

const device = (id: string, name: string, minutes: number, more = {}) => ({ id, device: name, address: "192.0.2.7", first_seen: ago(minutes + 3 * day), last_seen: ago(minutes), ...more });
const person = (id: string, name: string, role: string, set: number, sessions: object[], more = {}) => ({
  id,
  name,
  role,
  role_name: roles.find((one) => one.id === role)!.name,
  accounts: null as string[] | null,
  state: "active",
  created: ago(set + day),
  has_password: true,
  password_set: ago(set),
  sessions,
  ...more,
});
const people = () => [
  person("5f0c", "Alex", "owner", 101 * day, [device("91ab", "Safari on MacBook", 0, { this_one: true }), device("92ab", "Safari on iPhone", 121), device("93ab", "Safari on iPad", 4 * day)]),
  person("3d44", "Robin", "admin", 22 * day, [device("a1", "Chrome on MacBook Air", 121)]),
  person("7a1b", "Sam", "key-manager", 35 * day, [device("b1", "Chrome on Pixel", day + 60), device("b2", "Edge on Windows", 5 * day)], { accounts: ["claude-personal.json", "codex-personal.json"] }),
  person("9c2d", "Kim", "viewer", 6 * day, [device("c1", "Safari on iPhone", 6 * day)]),
];
const made: Record<string, string[]> = { "3d44": ["docs-search", "client-demo"], "7a1b": ["family-app", "photo-tagger"], "5f0c": ["laptop", "phone", "old-laptop"] };
const keysOf = (id: string) => (made[id] ?? []).map((consumer) => ({ consumer, fingerprint: fingerprintOf(keys.find((k) => k.name === consumer)!) }));

const invite = { id: "77d1", kind: "invite", name: "Lee", role: "viewer", role_name: "Viewer", accounts: null, by: "Alex", created: ago(day), expires: ahead(2 * day + 60) };

const long = "Somebody with a name that goes on and on <b>&amp; ünï";
const listed = (flags: Set<string>) => {
  if (flags.has("alone")) return people().slice(0, 1);
  const out = people();
  if (flags.has("limited")) out[3] = { ...out[3]!, state: "off", sessions: [] };
  if (flags.has("many")) for (let i = 0; i < 200; i++) out.push({ ...person(`p${i}`, `${i % 5 ? "Person" : long} ${i}`, i % 2 ? "viewer" : "admin", 30 * day, []) });
  return out;
};
const find = (ctx: Ctx) => listed(ctx.flags).find((one) => one.id === ctx.params.id);
const needsPerson = (then: (ctx: Ctx, one: ReturnType<typeof people>[number]) => unknown): Handler => (ctx) => {
  const one = find(ctx);
  return one ? then(ctx, one) : refuse(404, "not_found", "This person is gone.");
};
const mine = (flags: Set<string>) => {
  if (flags.has("adminkey")) return refuse(409, "no_person", "You are signed in with the admin key, not as a person.");
  const [alex, , sam, kim] = people();
  if (flags.has("viewer")) return { ...kim!, name: "Lee", sessions: [device("91ab", "Safari on MacBook", 0, { this_one: true })] };
  if (flags.has("deputy")) return { ...sam!, id: "4d3e", name: "Noor", role: "r-9f8e", role_name: "Deputy", sessions: [device("91ab", "Safari on MacBook", 0, { this_one: true })] };
  if (flags.has("manager")) return { ...sam!, sessions: [device("91ab", "Safari on MacBook", 0, { this_one: true }), ...sam!.sessions] };
  return alex;
};
const equal = "This person may do as much as you. Only an owner can change their role or make a link for a new password for them.";
const secret = (kind: string, flags: Set<string>) => `${flags.has("local") ? "http://localhost:8317" : "https://gateway.acme.test"}/admin#join=EXAMPLE-${kind}-7k2m`;

// the computers of a person. Flags: nocomputer for none, nodevices when they can't be read,
// codeover when a code is used up between the look and the yes. The codes that work are in `asking`
const computer = (id: string, name: string, minutes: number | null, waiting: { key: string; change: string }[] = []) => ({ id, name, created: ago(20 * day), last_seen: minutes === null ? null : ago(minutes), waiting });
const computersOf = perBrowser("computers", (flags) => {
  const all: Record<string, ReturnType<typeof computer>[]> = {
    "5f0c": [
      computer("d1", "Alex's MacBook", 1),
      computer("d2", "Studio", 3 * day, [
        { key: "laptop", change: "renewed" },
        { key: "family-app", change: "new" },
      ]),
    ],
    "7a1b": [computer("d3", "Sam's laptop", 40, [{ key: "photo-tagger", change: "gone" }])],
  };
  return flags.has("nocomputer") ? {} : all;
});
const myId = (flags: Set<string>) => (flags.has("viewer") ? "9c2d" : flags.has("manager") ? "7a1b" : flags.has("deputy") ? "4d3e" : "5f0c");
const asking: Record<string, string> = { "ABCD-EFGH": "MacBook of Ada", "LONG-NAME": "a-very-long-name-of-a-computer-that-nobody-would-type-by-hand.office.acme.test" };
const over = () => refuse(410, "code_over", "This code is over.");
const drop = (ctx: Ctx, person: string, id: string) => {
  const all = computersOf(ctx.flags, true);
  if (!all[person]?.some((one) => one.id === id)) return refuse(404, "not_found", "This computer is gone.");
  all[person] = all[person].filter((one) => one.id !== id);
  return { status: "ok" };
};

export const routes: Routes = {
  "GET /people": ({ flags }) => {
    if (flags.has("damaged")) return { state: "damaged", people: [], invites: [], other_devices: { missing: [], places: [] } };
    if (flags.has("nobody")) return { state: "empty", people: [], invites: [], other_devices: { missing: [{ code: "no_owner", message: "An owner needs a password." }], places: [] } };
    return {
      state: "ready",
      people: listed(flags).map((one) => ({ ...one, devices: computersOf(flags)[one.id] ?? [] })),
      invites: flags.has("alone") ? [] : [invite],
      other_devices: { missing: flags.has("local") ? [{ code: "not_allowed", message: "Set management.admin-page to remote." }] : [], places: [{ origin: "http://localhost:8317" }, ...(flags.has("local") ? [] : [{ origin: "https://gateway.acme.test" }])] },
    };
  },
  "GET /people/:id": needsPerson(({ flags }, one) => ({ ...one, devices: computersOf(flags)[one.id] ?? [], client_keys: keysOf(one.id) })),
  // a deputy may do more than Robin, who is an admin, and still is no owner
  "PATCH /people/:id": asks(
    needsPerson(({ flags, body }, one) => {
      if (flags.has("deputy") && "role" in body && one.role === "admin") return refuse(403, "equal_rights", equal);
      if (flags.has("recruiter") && body.accounts != null) return refuse(403, "no_right", "Your role does not allow this.");
      return one.role === "owner" ? refuse(409, "last_owner", "This is the last owner.") : { status: "ok" };
    }),
  ),
  "POST /people/:id/remove": asks(needsPerson((_, one) => ({ status: "ok", client_keys: keysOf(one.id) }))),
  "POST /people/:id/link": asks(needsPerson(({ flags, body }) => flags.has("manager") || flags.has("deputy") ? refuse(403, "equal_rights", equal) : ({ status: "ok", id: "77d2", link: secret("password", flags), expires: ahead((body.hours ?? 24) * 60) }))),
  "POST /people/:id/sessions/end": asks(needsPerson((_, one) => ({ status: "ok", ended: one.sessions.length }))),
  "POST /people/:id/sessions/:session/end": asks(needsPerson(() => ({ status: "ok", ended: 1 }))),
  "POST /people/start-over": asks(() => ({ status: "ok" })),
  "POST /invites": asks(({ body, flags }) => {
    if (!("accounts" in body)) return refuse(400, "invalid_body");
    if (flags.has("recruiter") && body.accounts != null) return refuse(403, "no_right", "Your role does not allow this.");
    if (listed(flags).some((one) => one.name.toLowerCase() === body.name.toLowerCase())) return refuse(409, "name_in_use", "This name is in use.");
    if (body.role === "key-manager" && !body.accounts?.length) return refuse(400, "no_accounts", "Pick accounts.");
    return { status: "ok", id: "77d3", link: secret("invite", flags), expires: ahead((body.hours ?? 24) * 60) };
  }),
  "POST /invites/:id/cancel": asks(() => ({ status: "ok" })),
  "GET /roles": ({ flags }) => ({ roles: flags.has("custom") ? [...roles, own] : roles, areas }),
  "POST /roles": asks(() => ({ status: "ok", id: own.id })),
  "PUT /roles/:id": asks(({ flags }) => (flags.has("deputy") ? refuse(403, "equal_role", "You have this role yourself, or someone who may do as much as you has it. Only an owner can change it.") : { status: "ok", id: own.id })),
  "POST /roles/:id/remove": asks(() => ({ status: "ok" })),
  "POST /people/:id/devices/:device/end": asks((ctx) => drop(ctx, ctx.params.id!, ctx.params.device!)),
  "GET /me/devices": ({ flags }) => (flags.has("adminkey") ? refuse(409, "no_person", "You are signed in with the admin key, not as a person.") : flags.has("nodevices") ? refuse(500, "read_failed") : { devices: computersOf(flags)[myId(flags)] ?? [] }),
  "GET /me/devices/code/:code": ({ params }) => (asking[params.code!] ? { name: asking[params.code!] } : over()),
  "POST /me/devices": asks((ctx) => {
    const name = asking[ctx.body.code];
    // approved elsewhere a moment before
    if (!name || ctx.flags.has("codeover")) return over();
    const all = computersOf(ctx.flags, true);
    const me = myId(ctx.flags);
    all[me] = [...(all[me] ?? []), computer("d9", name, null, [{ key: "laptop", change: "new" }])];
    return { status: "ok" };
  }),
  "POST /me/devices/:id/end": (ctx) => drop(ctx, myId(ctx.flags), ctx.params.id!),
  "GET /me": ({ flags }) => mine(flags),
  "POST /me/password": ({ body }) => {
    if (body.current !== "example-password") return refuse(403, "wrong_password", "That is not your password.");
    return body.password?.length >= 12 ? { status: "ok", ended: 2 } : refuse(400, "invalid_password");
  },
  "POST /me/sessions/end": () => ({ status: "ok", ended: 2 }),
  "POST /me/sessions/:id/end": () => ({ status: "ok", ended: 1 }),
};
