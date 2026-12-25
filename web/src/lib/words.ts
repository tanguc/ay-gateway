// Codes of the gateway in plain words. A page never shows a code.

import { session } from "@/api/session";

const providers: Record<string, string> = {
  claude: "Claude",
  codex: "Codex",
  copilot: "Copilot",
  "github-copilot": "Copilot",
  gemini: "Gemini",
  antigravity: "Antigravity",
  kimi: "Kimi",
  "kimi-ai": "Kimi",
  xai: "xAI",
  devin: "Devin",
  meta: "Meta",
  vertex: "Vertex",
  interactions: "Gemini Interactions",
};

export function provider(id: string) {
  if (Object.hasOwn(providers, id)) return providers[id]!;
  return id.startsWith("openai-compat") ? "OpenAI compatible" : id || "Unknown provider";
}

const apps: Record<string, string> = {
  "claude-code": "Claude Code",
  codex: "Codex",
  opencode: "OpenCode",
  cursor: "Cursor",
  "openai-python": "Python SDK",
  "openai-node": "TypeScript SDK",
  "anthropic-python": "Python SDK",
  "anthropic-typescript": "TypeScript SDK",
  "(not recorded)": "Not recorded",
  "(none)": "No app",
  unknown: "Unknown",
};

/** The name of a program. An unknown one is unknown:<name>:<fingerprint> */
export function app(id: string) {
  if (Object.hasOwn(apps, id)) return apps[id]!;
  if (id.startsWith("unknown:")) return id.split(":")[1] || "Unknown";
  return id;
}

/** How a key is told apart: its last characters, or its fingerprint when the gateway has none (a short key, a key that is gone) */
export const keyEnd = (key?: { last4?: string; fingerprint: string }) => (key ? (key.last4 ? `…${key.last4}` : key.fingerprint) : "");

/** What a key without a name is called on every page, with keyEnd behind it */
export const noName = "No name";

const ends = new Map<string, string>();

// the keys of one person are not the next one's to see
session.watch(() => {
  if (session.get().state === "out") ends.clear();
});

/** The list of keys says how each key ends. Usage and logs only name a key by its fingerprint, so keyName looks here */
export function rememberKeys(list: { unnamed_list?: { fingerprint: string; last4?: string }[] | null }) {
  ends.clear();
  for (const key of list.unnamed_list ?? []) if (key.last4) ends.set(key.fingerprint, key.last4);
}

/** Whose a row of the usage is. Some stand for requests without a named key */
export function keyName(id: string) {
  if (id === "(other)") return "All the rest";
  if (id === "(unknown)") return "Unknown";
  if (id === "other:no-key") return "Without a key";
  if (id === "other:login") return "Another sign-in";
  if (id.startsWith("unnamed:")) return `${noName} ${ends.has(id.slice(8)) ? `…${ends.get(id.slice(8))}` : id.slice(8)}`;
  if (id.startsWith("scope:")) return `Group ${id.slice(6)}`;
  const earlier = /^(.+)#(\d+)$/.exec(id);
  return earlier ? `${earlier[1]}, revoked` : id;
}

/** a, b and c */
export function list(names: string[], most = 3) {
  const shown = names.length > most ? [...names.slice(0, most - 1), `${names.length - most + 1} more`] : names;
  return shown.length < 2 ? (shown[0] ?? "") : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
}
