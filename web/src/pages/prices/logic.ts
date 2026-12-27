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

/** Letters and numbers only, as the gateway compares names */
const fold = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** One line for each host of a seller: a login format like "claude" has several */
export const placeOf = (o: Offer) => (o.upstream_host ? `${o.seller} ${o.upstream_host}` : o.seller);

export function pick(offers: Offer[], { words, seller, only }: { words: string; seller: string; only: boolean }) {
  const all = words.split(/\s+/).map(fold).filter(Boolean);
  return offers.filter((o) => {
    if (seller && placeOf(o) !== seller) return false;
    if (only && o.state !== "active") return false;
    const text = [o.model, ...(o.other_names ?? []), o.seller_model, o.display_name ?? ""].map(fold).join("\n");
    return all.every((word) => text.includes(word));
  });
}

/** The same model elsewhere: the same id, without the maker in front and the ":free" some sellers add */
export function elsewhere(offers: Offer[], one: Offer) {
  const bare = (o: Offer) => fold(o.seller_model.slice(o.seller_model.lastIndexOf("/") + 1).replace(/:free$/i, ""));
  return offers.filter((o) => o !== one && bare(o) === bare(one));
}

/** Whether the lists of the sellers are read: without one no price has a time */
export const listsOn = (offers: Offer[]) => offers.some((o) => o.source === "fetched");
