import type { Account } from "@/api/accounts";
import { type Key, type KeyList, type KeyRules, reachOf, type UnnamedKey } from "@/api/keys";
import type { Computer } from "@/api/computers";
import type { Act, Area, Rights } from "@/api/session";
import { keyEnd, labelOf, list, provider } from "@/lib/words";

// GET /people, /me, /roles, see docs/admin-people.md

export type Device = { id: string; device: string; address: string; first_seen: string; last_seen: string; this_one?: boolean };

export type Someone = {
  id: string;
  name: string;
  role: string;
  role_name: string;
  accounts: string[] | null;
  state: "active" | "off";
  created?: string;
  has_password: boolean;
  password_set: string | null;
  sessions: Device[];
  /** the computers ay runs on for this person */
  devices?: Computer[] | null;
  /** only from /people/:id, for who may see keys. null when the gateway can't tell */
  client_keys?: { consumer: string; fingerprint: string }[] | null;
};

export type Invite = { id: string; kind: "invite" | "password"; name: string; role: string; role_name: string; accounts: string[] | null; by: string; created: string; expires: string };

export type People = {
  state: "ready" | "empty" | "damaged" | "off";
  people: Someone[];
  invites: Invite[];
  other_devices: { missing: { code: string; message: string }[]; places: { origin: string }[] };
};

export type Role = { id: string; name: string; rights: Rights; built_in: boolean };
export type Roles = { roles: Role[]; areas: { area: Area; acts: Act[] }[] };

export type Link = { status: string; id: string; link: string; expires: string };

export const manager = "key-manager";

const known: Record<string, { about: string; bold: string; text: string }> = {
  owner: { about: "Everything", bold: "may then do everything.", text: "Also change people, and take rights away from you." },
  admin: {
    about: "All but people and gateway settings",
    bold: "may then change keys, accounts and routing.",
    text: "Also see what was asked in failed requests. Not people, and not the gateway settings.",
  },
  [manager]: { about: "Keys only, for chosen accounts", bold: "may then make and revoke keys.", text: "Only for the accounts you choose. Nothing else." },
  viewer: { about: "Usage and logs, no request texts", bold: "may then only look.", text: "Usage and logs, without the text of requests." },
};

const areas: Record<Area, { name: string; about?: string }> = {
  usage: { name: "Usage" },
  keys: { name: "Keys", about: "Make, renew, pause, revoke, choose accounts" },
  accounts: { name: "Accounts", about: "Plans and keys you bought" },
  routing: { name: "Routing" },
  logs: { name: "Logs", about: "What failed and why, no texts" },
  texts: { name: "Texts", about: "What was asked, can be private" },
  history: { name: "History" },
  people: { name: "People and roles" },
  settings: { name: "Gateway settings", about: "Plugins, logs, earlier settings" },
  ask: { name: "Ask AI", about: "Ask, and get changes proposed" },
};

/** An area this page is too old for keeps its own name */
export const areaOf = (area: string) => (Object.hasOwn(areas, area) ? areas[area as Area] : { name: area });

/** The right for the names of accounts, for the roles table: a line of its own below Accounts */
export const namesRight = { name: "Account names", about: "In usage, logs and history. No Accounts page" };

const onlyNames = (acts: Act[] | undefined) => acts?.length === 1 && acts[0] === "names";

/** The rights of a role people made, in one line */
export function rightsText(rights: Rights) {
  const small = (area: string) => areaOf(area).name.toLowerCase();
  // ask has no see and no change, only use
  // the names of accounts alone are no look at the accounts
  const names = onlyNames(rights.accounts);
  const all = Object.entries(rights).filter(([area, acts]) => area !== "ask" && acts?.length && !(area === "accounts" && names));
  const change = all.filter(([, acts]) => acts!.some((act) => act !== "see")).map(([area]) => small(area));
  const see = all.filter(([, acts]) => acts!.every((act) => act === "see")).map(([area]) => small(area));
  const parts = [change.length && `change ${list(change, 4)}`, see.length && `see ${list(see, 4)}`, names && "see account names", rights.ask?.includes("use") && "use Ask AI"].filter((one): one is string => !!one).join(", ");
  return parts ? parts[0]!.toUpperCase() + parts.slice(1) : "Nothing yet";
}

export const roleText = (role: Pick<Role, "id" | "rights">) => (Object.hasOwn(known, role.id) ? known[role.id]!.about : rightsText(role.rights));

/** What a person may do, for the list */
/** How many accounts of someone came without a name: the reader does not see accounts */
export const unnamedOf = (person: { accounts: string[] | null }) => person.accounts?.filter((id) => !id).length ?? 0;

export function mayDo(person: Pick<Someone, "role" | "accounts">, roles: Role[] | undefined) {
  if (person.accounts) return `Keys, for ${person.accounts.length} ${person.accounts.length === 1 ? "account" : "accounts"}`;
  const role = roles?.find((one) => one.id === person.role);
  if (role) return roleText(role);
  return Object.hasOwn(known, person.role) ? known[person.role]!.about : "";
}

/** What the box says before a role is given */
export function roleNote(name: string, role: Role) {
  const one = Object.hasOwn(known, role.id) ? known[role.id]! : null;
  return { bold: `${name} ${one?.bold ?? "may then do this."}`, text: `${one?.text ?? `${rightsText(role.rights)}.`} It works at once.` };
}

// by sound, as far as the first letters tell: a Usage reader, an Admin
export const a = (word: string) => `${/^(?!us|uni|eu|one)[aeiou]/i.test(word) ? "an" : "a"} ${word}`;

/** Only a role with nothing but keys can be limited to accounts. A key manager has to be */
export const canLimit = (role: Pick<Role, "id" | "rights"> | undefined) =>
  !!role && (role.id === manager || (Object.entries(role.rights).every(([area, acts]) => area === "keys" || area === "ask" || !acts?.length) && !!role.rights.keys?.length));

/** Turning on a change turns on the look, and without the look there is no change. The names of accounts stand without the look, and the look has them in it */
export function flipRight(rights: Rights, area: Area, act: Act): Rights {
  const had = rights[area] ?? [];
  const more = (): Act[] => [...new Set<Act>(["see", ...had, act])].filter((one) => one !== "names");
  // an area without a look, like ask: its one act stands alone
  const alone = act === "use" || act === "names";
  const next = alone ? (had.includes(act) ? [] : had.includes("see") ? had : [act]) : had.includes(act) ? (act === "see" ? [] : had.filter((one) => one !== act)) : more();
  const { [area]: _, ...rest } = rights;
  return next.length ? { ...rest, [area]: next } : rest;
}

const order: Act[] = ["names", "see", "change", "remove", "use"];
export function sameRights(a: Rights, b: Rights) {
  const flat = (rights: Rights) =>
    Object.entries(rights)
      .flatMap(([area, acts]) => order.filter((act) => acts?.includes(act)).map((act) => `${area} ${act}`))
      .sort()
      .join();
  return flat(a) === flat(b);
}

export function lastSeen(person: Pick<Someone, "sessions">): string | null {
  return person.sessions.reduce<string | null>((last, one) => (!last || Date.parse(one.last_seen) > Date.parse(last) ? one.last_seen : last), null);
}

/** Owners who can sign in. The last one keeps the role */
export const onlyOwner = (person: Someone, people: Someone[]) => person.role === "owner" && people.filter((one) => one.role === "owner" && one.state === "active").length < 2;

// Accounts by the id a key or a person is given. A provider with three bought
// keys has three of them.

export type Reachable = { id: string; name: string; about: string; week: number | null; state: Account["state"] | "gone" };

export function reachables(accounts: Account[]): Reachable[] {
  return accounts.flatMap((one) => {
    const about = one.kind === "plan" ? [provider(one.provider), one.plan].filter(Boolean).join(" ") : "Bought key";
    const left = one.limits.find((limit) => ["7d", "week", "weekly", "seven_day"].includes(limit.window));
    const week = left ? Math.max(0, Math.round(100 - left.used_percent)) : null;
    if (one.keys?.length) {
      return one.keys.map((key) => ({
        id: key.id,
        name: one.keys!.length > 1 ? `${one.name}, key ${key.rank}` : one.name,
        about,
        week,
        state: one.enabled ? key.state : ("off" as const),
      }));
    }
    return one.account_ids.map((id) => ({ id, name: one.name, about, week, state: one.enabled ? one.state : ("off" as const) }));
  });
}

export const nameIn = (accounts: Reachable[], id: string) => accounts.find((one) => one.id === id)?.name ?? id.replace(/\.json$/, "").replace(/^openai-compatibility:([^:]+):.*$/, "$1");

/** A row of the table: a key with a name, or one without */
export type KeyRow = {
  id: string;
  name: string;
  /** the end of a key without a name */
  code: string;
  key: Key | null;
  unnamed: UnnamedKey | null;
  /** in the order they answer */
  accounts: Set<string>;
  /** the key it follows */
  same: string;
  followers: string[];
  rules: KeyRules | null;
  own: boolean;
  lastUsed?: string;
};

export function keyRows(keys: KeyList): KeyRow[] {
  const shared = new Set((keys.accounts ?? []).filter((one) => one.scope === keys.default_scope).map((one) => one.id));
  return [
    ...keys.consumers.map((key) => ({
      id: key.name,
      name: key.name,
      code: "",
      key,
      unnamed: null,
      accounts: new Set(reachOf(key).map((one) => one.id)),
      same: key.answers?.same_as ?? "",
      followers: key.answers?.followed_by ?? [],
      rules: key.rules,
      own: key.key_list.some((one) => one.fingerprint === keys.gateway_key),
      lastUsed: key.last_used_at,
    })),
    ...keys.unnamed_list.map((key) => ({
      id: `unnamed ${key.fingerprint}`,
      name: labelOf(key),
      code: keyEnd(key),
      key: null,
      unnamed: key,
      accounts: shared,
      same: "",
      followers: [],
      rules: null,
      own: key.fingerprint === keys.gateway_key,
      lastUsed: key.last_used_at,
    })),
  ];
}

const broken: Partial<Record<Reachable["state"], string>> = {
  needs_sign_in: "signed out",
  needs_verification: "waiting for a verification",
  plan_ended: "plan ended",
  off: "switched off",
  error: "not working",
  gone: "gone",
};

/** Why an account a key was given does not answer. Empty when it does */
export const badState = (account: Reachable) => broken[account.state] ?? "";

export type Step = { title: string; text: string; look?: "cut" | "dead" | "err" };

export type Why = { title: string; bad: boolean; steps: Step[]; sum: string; may?: "give" | "take"; /** the key whose accounts it uses */ same?: string };

/** The way from a key to an account, or where it ends */
export function whyOf(row: KeyRow, account: Reachable, accounts: Reachable[], scopes: Map<string, string>, shared: string | undefined, used: string): Why {
  const yes = row.accounts.has(account.id);
  const bad = badState(account);
  const given = [...row.accounts];
  // a share for the new one, or of the one that goes, is for a person to decide
  const shares = row.key?.answers?.order === "by-share";
  const elsewhere = row.same ? `It uses the same accounts as ${row.same}. Change them there, or give this key accounts of its own.` : shares ? "Its accounts have shares, so change them on the page of the key." : "";
  const along = row.followers.length ? ` ${list(row.followers, 4)} ${row.followers.length === 1 ? "follows" : "follow"} this key and ${row.followers.length === 1 ? "changes" : "change"} too.` : "";
  const start: Step = { title: row.code ? `${row.name} ${row.code}` : row.name, text: row.own ? "The gateway's own key" : used };
  if (!yes) {
    const mine = scopes.get(account.id);
    // the gateway doesn't let one key use two closed groups
    const other = mine && mine !== shared ? given.find((id) => scopes.get(id) && scopes.get(id) !== shared && scopes.get(id) !== mine) : undefined;
    return {
      title: `No, it can't reach ${account.name}`,
      bad: false,
      steps: [
        { ...start, look: "cut" },
        {
          title: account.name,
          look: "dead",
          text: other ? `Belongs to ${mine}. This key already uses ${nameIn(accounts, other)} from ${scopes.get(other)}.` : "Nothing gives this key the account",
        },
      ],
      sum: other
        ? `Accounts of ${mine} and ${scopes.get(other)} never share a key. Make a second key instead.`
        : row.key
          ? elsewhere || `Giving it works at once.${along}`
          : "Give the key a name to choose its accounts.",
      may: row.key && !other && !elsewhere ? "give" : undefined,
      same: row.same || undefined,
    };
  }
  const how: Step = !row.key
    ? { title: "No name, no limits", text: `So it reaches everything in ${shared || "the shared group"}` }
    : row.same
      ? { title: `Same accounts as ${row.same}`, text: list(given.map((id) => nameIn(accounts, id)), 4) }
      : { title: "Picked by hand", text: "For this key alone" };
  const models = row.rules?.models;
  return {
    title: bad ? `It may, but ${account.state === "plan_ended" ? `the plan of ${account.name} has ended` : `${account.name} is ${bad}`}` : `Yes, it reaches ${account.name}`,
    bad: !!bad,
    steps: [
      start,
      how,
      { title: "Models", text: models?.length ? `Only ${list(models, 4)}` : "All models of this account", look: bad ? "cut" : undefined },
      {
        title: account.name,
        text: bad ? `${bad[0]!.toUpperCase()}${bad.slice(1)}, so requests are refused` : account.state === "limit_reached" ? "At its limit for now" : account.week === null ? "Works" : `${account.week}% of the week left`,
        look: bad ? "err" : undefined,
      },
    ],
    sum: !row.key
      ? "Give the key a name to choose its accounts."
      : given.length < 2 && !row.same
        ? "It is the only account of this key. Pause or revoke the key to stop it."
        : elsewhere || along.trim(),
    may: row.key && !elsewhere && given.length > 1 ? "take" : undefined,
    same: row.same || undefined,
  };
}
