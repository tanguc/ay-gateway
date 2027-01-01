import type { Tone } from "@/components/ui/status";
import { provider } from "@/lib/words";
import type { Offer, Size } from "./data";

export const sizes = {
  short: { new: 100_000, reread: 2_000_000, written: 30_000 },
  day: { new: 1_000_000, reread: 40_000_000, written: 300_000 },
  long: { new: 3_000_000, reread: 150_000_000, written: 900_000 },
} satisfies Record<string, Size>;
export type Ready = keyof typeof sizes;

const most = 1_000_000_000_000;
const good = (n: number) => Number.isInteger(n) && n >= 0 && n <= most;

/** The size in the address: a ready one, or "new-reread-written". Anything else is a day */
export function sizeOf(text: string | null): { ready: Ready | "own"; size: Size } {
  if (text && Object.hasOwn(sizes, text)) return { ready: text as Ready, size: sizes[text as Ready] };
  const n = /^\d+-\d+-\d+$/.test(text ?? "") ? text!.split("-").map(Number) : [];
  if (n.length === 3 && n.every(good) && n.some(Boolean)) return { ready: "own", size: { new: n[0]!, reread: n[1]!, written: n[2]! } };
  return { ready: "day", size: sizes.day };
}

/** "40 million", "1.5M", "300k" or "300,000", null for what is no number of tokens */
export function typed(text: string): number | null {
  const m = /^(\d+(?:\.\d+)?)\s*(k|thousand|m|million|b|billion)?$/i.exec(text.trim().replace(/[,_]/g, ""));
  if (!m) return null;
  const by = { k: 1e3, t: 1e3, m: 1e6, b: 1e9 }[(m[2]?.[0] ?? "").toLowerCase()] ?? 1;
  const n = Math.round(Number(m[1]) * by);
  return good(n) ? n : null;
}

/**
 * Who sells it. A bought key with an address of its own counts as "claude" or "codex",
 * after the way it is asked: there the address is the seller
 */
export function sellerOf(o: Offer): { name: string; host: string } {
  const name = provider(o.seller);
  if (o.upstream_host && name !== o.seller) return { name: o.upstream_host.replace(/^api\./, ""), host: "" };
  return { name, host: o.upstream_host ?? "" };
}

/** One offer in the address of the page */
export const idOf = (o: Offer) => [o.seller, o.upstream_host ?? "", o.seller_model].join(" ");

export const nameOf = (o: Offer) => o.display_name || o.model;

/** Letters and numbers only, as the gateway compares names */
const fold = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

export function pick(offers: Offer[], { words, seller, only }: { words: string; seller: string; only: boolean }) {
  const all = words.split(/\s+/).map(fold).filter(Boolean);
  return offers.filter((o) => {
    if (seller && sellerOf(o).name !== seller) return false;
    if (only && o.state !== "active") return false;
    const text = [o.model, ...(o.other_names ?? []), o.seller_model, o.display_name ?? "", sellerOf(o).name].map(fold).join("\n");
    return all.every((word) => text.includes(word));
  });
}

/** The same model elsewhere: the same id, without the maker in front and the ":free" some sellers add */
export function elsewhere(offers: Offer[], one: Offer) {
  const bare = (o: Offer) => fold(o.seller_model.slice(o.seller_model.lastIndexOf("/") + 1).replace(/:free$/i, ""));
  return offers.filter((o) => o !== one && bare(o) === bare(one));
}

export const costOf = (o: Offer) => (o.session_usd === undefined ? null : Number(o.session_usd));
export const noReread = (o: Offer) => !!o.cache_read_as_input && !o.free;

/** What the costs of a list are held against */
export function scaleOf(offers: Offer[]) {
  const paid = offers.flatMap((o) => costOf(o) || []).sort((a, b) => a - b);
  // the bars end at the 80% mark, so that one very dear offer does not flatten the rest
  const top = paid.length > 5 ? paid[Math.floor((paid.length - 1) * 0.8)]! : (paid.at(-1) ?? 0);
  return { least: paid[0] ?? 0, top, many: paid.length > 1, cut: (paid.at(-1) ?? 0) > top * 1.001 };
}
export type Scale = ReturnType<typeof scaleOf>;

const states: Record<string, { tone: Tone; text: string; until?: string }> = {
  active: { tone: "ok", text: "Works" },
  resting: { tone: "soon", text: "Rests", until: "Rests until" },
  limit_reached: { tone: "full", text: "Limit reached", until: "Limit until" },
  needs_sign_in: { tone: "out", text: "Signed out" },
  needs_verification: { tone: "out", text: "Verify account" },
  plan_ended: { tone: "out", text: "Plan ended" },
  error: { tone: "out", text: "Gives errors" },
  off: { tone: "paused", text: "Off" },
};
export function stateOf(o: Offer, moment: (at: string) => string): { tone: Tone; text: string } {
  const one = Object.hasOwn(states, o.state) ? states[o.state]! : { tone: "look" as const, text: "Can't answer now", until: undefined };
  return { tone: one.tone, text: one.until && o.until ? `${one.until} ${moment(o.until)}` : one.text };
}

/** Words for the same thing, tried for each other when nothing is found */
const said = ["uncensored", "abliterated", "unrestricted"];
export function otherWords(offers: Offer[], words: string) {
  const text = words.toLowerCase();
  const word = said.find((one) => text.includes(one));
  if (!word) return null;
  const rest = text.replace(word, "").replace(/\s+/g, " ").trim();
  const others = said.filter((one) => one !== word);
  const tries = [...new Set([...others.map((one) => `${rest} ${one}`.trim()), ...others, rest])].filter(Boolean);
  const found = tries.map((one) => ({ words: one, count: pick(offers, { words: one, seller: "", only: false }).length })).filter((one) => one.count);
  return found.length ? { word, found } : null;
}
