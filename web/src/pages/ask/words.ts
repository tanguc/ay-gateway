import { part } from "@/api/client";
import type { Area, Act } from "@/api/session";
import type { Card, Context } from "./chat";

// only the last step of a removal gets the red button
const removals = /_(revoke|remove|delete|cancel)$/;
const buttons: Record<string, string> = {
  consumer_create: "Make the key",
  consumer_replace_key: "Make a new key",
  consumer_revoke: "Revoke",
  unnamed_key_revoke: "Revoke",
  invite_create: "Make the link",
  invite_cancel: "Take it back",
  person_sign_out: "Sign out",
  config_file_put_back: "Put them back",
  config_version_restore: "Go back",
};

export function yesOf(card: Card) {
  const removes = removals.test(card.tool);
  return { removes, yes: buttons[card.tool] ?? (removes ? "Remove" : "Do it") };
}

/** The name in /consumers/bot/accounts, still as it is in the address */
const target = (card: Card) => card.operation.path.split("/")[2] ?? "";

const ends: Record<string, string> = {
  consumer_create: "The key is made",
  consumer_replace_key: "The key is new, the old one has stopped",
  consumer_revoke: "The key is revoked",
  unnamed_key_revoke: "The key is revoked",
  invite_create: "The link is made",
  config_file_put_back: "The file is right again",
};

export function doneOf(card: Card): { text: string; link?: { text: string; to: string } } {
  const text = ends[card.tool] ?? "Done";
  const name = card.tool === "consumer_create" ? card.operation.body?.name : undefined;
  if (typeof name === "string") return { text, link: { text: "Open the key", to: `/keys/${part(name)}` } };
  return { text };
}

/**
 * How a change is taken back: only where the gateway has an undo of its own,
 * or where the opposite is the same switch the other way.
 */
export function undoOf(card: Card): { path: string; body: Record<string, unknown> } | null {
  const body = card.operation.body ?? {};
  // it was like that already, the opposite would be a change
  if (card.changes.length && card.changes.every((one) => one.before === one.after)) return null;
  switch (card.tool) {
    case "consumer_set_accounts":
      return { path: `/consumers/${target(card)}/undo`, body: {} };
    case "account_switch":
      return typeof body.disabled === "boolean" ? { path: card.operation.path, body: { ...body, disabled: !body.disabled } } : null;
    case "provider_key_switch":
      return typeof body.off === "boolean" ? { path: card.operation.path, body: { ...body, off: !body.off } } : null;
  }
  return null;
}

type Named = { name?: string; id?: string };
export type Loaded = { keys?: { consumers?: Named[] }; accounts?: { accounts?: Named[]; list?: Named[] | null }; pools?: { pools?: Named[] } };

/** The names of the keys, accounts and pools the page has loaded */
export function namesOf({ keys, accounts, pools }: Loaded): Set<string> {
  const rows = [...(keys?.consumers ?? []), ...(accounts?.accounts ?? []), ...(accounts?.list ?? []), ...(pools?.pools ?? [])];
  return new Set(rows.flatMap((row) => [row.name, row.id]).filter((name): name is string => !!name));
}

/**
 * Tells the gateway what is open, so "this key" means something. The object
 * goes along only when it is a name the page has loaded: whoever made the link
 * wrote the address, and the model must not get a text of theirs
 */
export function contextOf(path: string, search: string, names: ReadonlySet<string>): Context {
  const [page = "", ...rest] = path.split("/").filter(Boolean);
  const query = new URLSearchParams(search);
  let object = query.get("id") ?? query.get("request") ?? rest.join("/");
  try {
    object = decodeURIComponent(object);
  } catch {
    // a % that belongs to the name
  }
  return { page: (page || "overview").slice(0, 200), ...(names.has(object) && { object }) };
}

const hints: { text: string; area: Area; act?: Act }[] = [
  { text: "Why were requests refused today?", area: "logs" },
  { text: "Make a key for a new app", area: "keys", act: "change" },
  { text: "Which account runs out first?", area: "accounts" },
  { text: "What did we use this week?", area: "usage" },
  { text: "Who changed something this week?", area: "history" },
];

export function hintsFor(can: (area: Area, act?: Act) => boolean, broken: boolean) {
  const list = hints.filter((one) => can(one.area, one.act)).map((one) => one.text);
  return [...(broken ? ["What is wrong with the config file?"] : []), ...list].slice(0, 4);
}
