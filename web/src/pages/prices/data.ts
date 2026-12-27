import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";

/** Tokens of what is compared: new input, input read again from the cache, output */
export type Size = { new: number; reread: number; written: number };
export type Rates = { input: string; output: string; cache_read: string };

/** One model at one seller, as GET /usage/prices/compare gives it */
export type Offer = {
  seller: string;
  /** missing when it is the usual one of the provider */
  upstream_host?: string;
  /** what a request names */
  model: string;
  other_names?: string[];
  /** the id the seller knows it by */
  seller_model: string;
  display_name?: string;
  /** a request for this name can go to another offer as well */
  shared?: boolean;
  /** missing without a known price, like session_usd */
  input?: string;
  cache_read?: string;
  output?: string;
  cache_read_as_input?: boolean;
  above?: ({ prompt_tokens: number } & Rates)[];
  session_usd?: string;
  /** what session_usd is made of */
  session_parts?: { new: string; reread: string; written: string };
  free?: boolean;
  source?: "config" | "fetched" | "built-in";
  fetched_at?: string;
  context_tokens?: number;
  state: string;
  until?: string;
};

export type Comparison = {
  built_in_date: string;
  /** whether the gateway reads the lists of the sellers */
  price_lists?: boolean;
  session: Size;
  total: number;
  offers: Offer[];
};

/** All offers at once: the page filters them, the gateway works out what a session costs */
export const pricesQuery = (size: Size) => ({
  queryKey: ["prices", size.new, size.reread, size.written],
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    api.get<Comparison>("/usage/prices/compare", { query: { new: size.new, reread: size.reread, written: size.written, limit: 10000 }, signal }),
});

export const usePrices = (size: Size, enabled = true) => useQuery({ ...pricesQuery(size), enabled, placeholderData: keepPreviousData });
