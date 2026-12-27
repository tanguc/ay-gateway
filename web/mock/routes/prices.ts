import { ago, ahead, refuse, type Routes } from "../lib";

type Rates = [input: number, reread: number | null, output: number];
type Raw = { seller: string; host?: string; model: string; also?: string[]; id: string; name?: string; rates?: Rates; above?: { tokens: number; rates: Rates }; source?: "config" | "fetched" | "built-in"; context?: number; state?: string; until?: string; shared?: boolean };

const acme = { seller: "acme-ai", host: "api.acme.example" };
const north = { seller: "north", host: "north.example.com" };
const claude = { seller: "claude", host: "api.pool.example.org" };
const raw: Raw[] = [
  { ...north, model: "deepseek-v4.1-flash", also: ["north/deepseek-v4.1-flash"], id: "deepseek/deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash", rates: [0.04, 0.002, 0.23], context: 1_048_576 },
  { ...acme, model: "acme/deepseek-flash-uncensored", also: ["deepseek-flash-uncensored"], id: "deepseek-v4-1-flash-uncensored", name: "DeepSeek V4.1 Flash Uncensored", rates: [0.165, 0.004125, 0.66], context: 1_000_000 },
  { ...claude, model: "pool/deepseek-flash-uncensored", id: "deepseek/deepseek-v4.1-flash-uncensored", name: "DeepSeek V4.1 Flash Uncensored", rates: [0.3135, 0.00784, 1.254], source: "config", context: 1_048_576 },
  { ...claude, model: "pool/deepseek-flash", id: "deepseek/deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash", rates: [0.2, 0.02, 0.8], context: 1_048_576, state: "limit_reached", until: ahead(190) },
  { ...acme, model: "glm-flash", id: "glm-5-3-flash", name: "GLM 5.3 Flash", rates: [0.15, 0.03, 0.5], context: 1_048_576, shared: true },
  { ...north, model: "glm-flash", also: ["north/glm-flash"], id: "z-ai/glm-5.3-flash", name: "GLM 5.3 Flash", rates: [0.075, 0.015, 0.25], context: 1_048_576, shared: true },
  { ...north, model: "kimi-pro", id: "moonshotai/kimi-k3.1-pro", name: "Kimi K3.1 Pro", rates: [0.3, 0.15, 8], context: 1_048_576 },
  { ...acme, model: "kimi-pro-abliterated", id: "kimi-k3-1-pro-abliterated", name: "Kimi K3.1 Pro Abliterated", rates: [1, 0.1, 5], context: 1_000_000 },
  { ...acme, model: "gemma", id: "gemma-4-31b-it", name: "Gemma 4 31B", rates: [0.2, null, 0.4], context: 256_000 },
  { ...north, model: "gemini-neon", id: "google/gemini-4-neon", name: "Gemini 4 Neon", rates: [3, 0.15, 15], above: { tokens: 200_000, rates: [6, 0.3, 22.5] }, context: 1_048_576 },
  { seller: "claude", model: "claude-opus-5-6", id: "claude-opus-5-6", name: "Claude Opus 5.6", rates: [4, 0.2, 20], source: "built-in", context: 1_000_000 },
  { seller: "claude", model: "claude-sonnet-5-6", id: "claude-sonnet-5-6", name: "Claude Sonnet 5.6", rates: [2, 0.1, 10], source: "built-in", context: 1_000_000 },
  { seller: "claude", model: "claude-haiku-5-5", id: "claude-haiku-5-5", name: "Claude Haiku 5.5", rates: [0.1, 0.01, 0.5], source: "built-in", context: 1_000_000 },
  { seller: "codex", model: "gpt-6-luna", id: "gpt-6-luna", name: "GPT-6 Luna", rates: [0.1, 0.01, 0.5], source: "built-in", context: 272_000, state: "needs_sign_in" },
  { seller: "old-seller", host: "old.example.net", model: "old/deepseek-flash", id: "deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash", rates: [0.1, 0.01, 0.4], source: "config", context: 163_840, state: "off" },
  { ...north, model: "nemo-free", id: "nvidia/nemo-3.5:free", name: "Nemo 3.5 (free)", rates: [0, 0, 0], context: 262_144 },
  { seller: "home", host: "gpu.example.com", model: "home/local", id: "local-default", context: 240_000 },
  { seller: "home", host: "gpu.example.com", model: "home/an-unusually-long-model-name-that-somebody-typed-for-a-test-2026-12", id: "local-research-122b-instruct-uncensored-int8-long-context", context: 480_000 },
];

const text = (n: number) => String(Number(n.toFixed(6)));
const rates = ([input, reread, output]: Rates) => ({ input: text(input), cache_read: text(reread ?? input), output: text(output) });

export const routes: Routes = {
  "GET /usage/prices/compare": ({ query, flags }) => {
    const size = { new: 1_000_000, reread: 40_000_000, written: 300_000 };
    for (const name of ["new", "reread", "written"] as const) {
      const n = query.get(name);
      if (n === null) continue;
      if (!/^\d+$/.test(n)) return refuse(400, "invalid_query", `${name} must be a number of tokens, like 1000000`);
      size[name] = Number(n);
    }
    // the flag: nobody reads the lists of the sellers
    const lists = !flags.has("nolists");
    const offers = (flags.has("empty") ? [] : raw).map((o) => {
      const known = o.rates && (lists || (o.source && o.source !== "fetched"));
      const r = known ? o.rates! : undefined;
      const cost = r && (r[0] * size.new + (r[1] ?? r[0]) * size.reread + r[2] * size.written) / 1e6;
      return {
        seller: o.seller,
        ...(o.host && { upstream_host: o.host }),
        model: o.model,
        ...(o.also && { other_names: o.also }),
        seller_model: o.id,
        ...(o.name && { display_name: o.name }),
        ...(o.shared && { shared: true }),
        ...(r && { ...rates(r), session_usd: text(cost!), session_parts: { new: text((r[0] * size.new) / 1e6), reread: text(((r[1] ?? r[0]) * size.reread) / 1e6), written: text((r[2] * size.written) / 1e6) }, source: o.source ?? "fetched", ...(!o.source && { fetched_at: ago(o.seller === "north" ? 190 : 1500) }) }),
        ...(r && r[1] === null && { cache_read_as_input: true }),
        ...(r && !r[0] && !r[2] && { free: true }),
        ...(r && o.above && { above: [{ prompt_tokens: o.above.tokens, ...rates(o.above.rates) }] }),
        context_tokens: o.context,
        state: o.state ?? "active",
        ...(o.until && { until: o.until }),
      };
    });
    offers.sort((a, b) => Number(!a.session_usd) - Number(!b.session_usd) || Number(a.session_usd) - Number(b.session_usd));
    return { currency: "USD", per_tokens: 1_000_000, query: "", built_in_date: "2026-12-25", price_lists: lists, session: size, total: offers.length, offers };
  },
};
