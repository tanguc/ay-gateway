import { isCode, say } from "@/api/errors";
import type { KeyList } from "@/api/keys";
import { nameFrom } from "../keys/logic";

// The key an account gets when it is connected

/** claude-gmail for the account "gmail" of Claude, and for one called claude-gmail too. An email gives what is in front of its @ */
export function keyNameFor(provider: string, account: string) {
  const name = nameFrom(account.replace(/@.*$/, ""));
  // "openai" says nothing about a service that only has its format
  const first = provider.startsWith("openai") ? "" : nameFrom(provider);
  if (!first || name === first || name.startsWith(`${first}-`)) return name;
  return name && nameFrom(`${first}-${name}`);
}

/** The name, or the next free one behind it: claude-gmail-2 */
export function freeName(name: string, taken: string[]) {
  if (!name || !taken.includes(name)) return name;
  for (let n = 2; ; n++) {
    const next = `${name.slice(0, 63 - `-${n}`.length)}-${n}`;
    if (!taken.includes(next)) return next;
  }
}

export type Try = {
  name: string;
  /** the id a key names the account by */
  account: string;
  /** the answer of an earlier try got lost, so the key may be there */
  lost?: boolean;
};

export type Left = Try & {
  /** what went wrong, "" when only a person is missing */
  why: string;
  /** the gateway does not know who "me" is */
  who?: boolean;
};

/** What is left to do after the key was refused, or null when it is there after all */
export function leftAfter(e: unknown, tried: Try, keys: KeyList | undefined): Left | null {
  const { name } = tried;
  if (isCode(e, "choose_person")) return { ...tried, why: "", who: true };
  if (isCode(e, "name_in_use")) {
    const there = keys?.consumers.find((one) => one.name === name);
    if (tried.lost && there?.accounts.length === 1 && there.accounts[0]!.id === tried.account) return null;
    const next = freeName(name, [name, ...(keys?.consumers ?? []).map((one) => one.name)]);
    return { ...tried, name: next, lost: false, why: `Another key is called ${name}, so here is a name that is free.` };
  }
  if (isCode(e, "unreachable")) return { ...tried, lost: true, why: say(e) };
  return { ...tried, why: say(e) };
}
