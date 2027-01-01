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

/** The name of a program. An unknown one is unknown:<name>:<fingerprint>, an agent that asks other models ask_model:<name> */
export function app(id: string): string {
  if (Object.hasOwn(apps, id)) return apps[id]!;
  if (id.startsWith("ask_model:")) return `ask_model from ${app(id.slice(10))}`;
  if (id.startsWith("unknown:")) return id.split(":")[1] || "Unknown";
  return id;
}

/** How a key is told apart: its last characters, or its fingerprint when the gateway has none (a short key, a key that is gone) */
export const keyEnd = (key?: { last4?: string; fingerprint: string }) => (key ? (key.last4 ? `…${key.last4}` : key.fingerprint) : "");

/** What a key without a name is called on every page, with keyEnd behind it */
export const noName = "No name";

/** A note without the signs that turn the text around them */
export const plainNote = (note = "") => note.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim();

/** What a key without a name is called: its note when it has one */
export const labelOf = (key?: { note?: string }) => plainNote(key?.note) || noName;

const seen = new Map<string, { last4?: string; note?: string }>();

// the keys of one person are not the next one's to see
session.watch(() => {
  if (session.get().state === "out") seen.clear();
});

/** The list of keys says how each key ends and what people call it. Usage and logs only name a key by its fingerprint, so keyName looks here */
export function rememberKeys(list: { unnamed_list?: { fingerprint: string; last4?: string; note?: string }[] | null }) {
  seen.clear();
  for (const key of list.unnamed_list ?? []) seen.set(key.fingerprint, key);
}

/** What stands behind the name of a key without one, "" for every other row of the usage */
export function keyCode(id: string) {
  const fingerprint = /^unnamed:(\w+)$/.exec(id)?.[1];
  return fingerprint ? keyEnd({ ...seen.get(fingerprint), fingerprint }) : "";
}

/** Can someone still give this row a name? */
export function isNameless(id: string) {
  const key = id.startsWith("unnamed:") ? seen.get(id.slice(8)) : undefined;
  return !!key && labelOf(key) === noName;
}

/** keyName without the end of the key, for a place that shows keyCode by itself */
export const shortKeyName = (id: string): string => (id.startsWith("unnamed:") ? labelOf(seen.get(id.slice(8))) : keyName(id));

/** Whose a row of the usage is. Some stand for requests without a named key */
export function keyName(id: string): string {
  if (id === "(other)") return "All the rest";
  if (id === "(unknown)") return "Unknown";
  if (id === "other:no-key") return "Without a key";
  if (id === "other:login") return "Another sign-in";
  if (id.startsWith("unnamed:")) return `${shortKeyName(id)} ${keyCode(id) || id.slice(8)}`;
  if (id.startsWith("scope:")) return `Group ${id.slice(6)}`;
  const earlier = /^(.+)#(\d+)$/.exec(id);
  return earlier ? `${earlier[1]}, revoked` : id;
}

/** a, b and c */
export function list(names: string[], most = 3) {
  const shown = names.length > most ? [...names.slice(0, most - 1), `${names.length - most + 1} more`] : names;
  return shown.length < 2 ? (shown[0] ?? "") : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
}

/** For a limit nobody has said yet, the same words everywhere */
export const limitNotKnown = "Limit not known";
