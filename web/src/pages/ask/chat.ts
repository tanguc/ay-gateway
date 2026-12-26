import { api, part, send as request } from "@/api/client";
import { ApiError, isCode, say } from "@/api/errors";
import { end, session } from "@/api/session";
import { readEvents } from "@/api/sse";
import { store } from "@/lib/store";

export type Change = { label: string; before?: string; after: string };

/** A change the model proposes. All of it is written by the gateway */
export type Card = {
  id: string;
  conversation: string;
  state: "open" | "running" | "done" | "failed" | "dismissed" | "expired";
  tool: string;
  title: string;
  text: string;
  changes: Change[];
  operation: { method: string; path: string; body?: Record<string, unknown> };
  destructive: boolean;
  confirm: "no" | "yes" | "maybe";
  type_name: "no" | "yes" | "maybe";
  typed_name?: string;
  digest: string;
  expires: string;
};

export type ServerItem =
  | { type: "question"; text: string }
  | { type: "tool"; id: string; name: string; says: string; state: "started" | "done" | "failed" }
  | { type: "text"; text: string }
  | { type: "card"; card: Card }
  // older_dropped: a long conversation lost its beginning
  | { type: "note"; code: string; message: string }
  | { type: "error"; code: string; message: string };

export type Item =
  | Exclude<ServerItem, { type: "card" } | { type: "note" }>
  // said: how it ended, when that went wrong. undone: taken back in this tab
  | { type: "card"; card: Card; said?: string; undone?: boolean }
  | { type: "note"; text: string };

export type Overview = {
  state: "ready" | "off" | "no_key";
  model?: string;
  per_day: number;
  left_today: number;
  running: boolean;
  may_set: boolean;
  /** false: the role has no right to ask. Missing on a gateway from before that right */
  may_ask?: boolean;
  conversations?: { id: string; title: string; updated: string }[];
};

export type Context = { page: string; object?: string };

type Chat = {
  id?: string;
  items: Item[];
  running: boolean;
  /** what is typed and not sent. Stays when the panel is closed */
  draft: string;
  /** why the last question was not taken */
  problem?: { code: string; text: string };
  /** the gateway has dropped this conversation, the next question starts a new one */
  over?: boolean;
};

export type Event = { event: string; data: Record<string, unknown> };

export const maxQuestion = 8000;
const empty: Chat = { items: [], running: false, draft: "" };

// The conversation lives here and not in the panel, so an answer goes on
// while the panel is closed. Keys and passwords never come in here.
export const chat = store<Chat>(empty);
const change = (next: Partial<Chat>) => chat.set({ ...chat.get(), ...next });

/** What the list looks like after one event */
export function apply(items: Item[], { event, data }: Event): Item[] {
  const last = items.at(-1);
  switch (event) {
    case "text": {
      const more = String(data.text ?? "");
      if (last?.type === "text") return [...items.slice(0, -1), { type: "text", text: last.text + more }];
      // an answer often starts with empty lines
      return more.trim() ? [...items, { type: "text", text: more.trimStart() }] : items;
    }
    case "tool": {
      const step = { ...data, type: "tool" } as Item & { type: "tool" };
      // ids start again with every question
      const asked = items.findLastIndex((one) => one.type === "question");
      const at = items.findIndex((one, i) => i > asked && one.type === "tool" && one.id === step.id);
      return at < 0 ? [...items, step] : items.with(at, step);
    }
    case "card":
      return [...items, { type: "card", card: data as unknown as Card }];
    case "error":
      return [...items, { type: "error", code: String(data.code ?? ""), message: String(data.message ?? "") }];
    case "done":
      if (data.reason === "length" && last?.type !== "error") return [...items, { type: "note", text: "The answer got too long and stops here." }];
      if (data.reason === "error" && last?.type !== "error") return [...items, { type: "error", code: "stopped", message: "The answer stopped before it was complete." }];
  }
  return items;
}

type Run = { stop: AbortController };
let run: Run | null = null;

export async function ask(question: string, context: Context) {
  const text = question.trim();
  const now = chat.get();
  if (!text || run || text.length > maxQuestion) return;
  const mine: Run = { stop: new AbortController() };
  run = mine;
  const before = now.over ? [] : now.items;
  chat.set({ id: now.id, items: [...before, { type: "question", text }], running: true, draft: "" });

  // words come many times a second, the page is drawn 25 times at most
  let queue: Event[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (run === mine && queue.length) change({ items: queue.reduce(apply, chat.get().items) });
    queue = [];
  };

  let complete = false;
  try {
    const answer = await request("POST", "/ask", { ...(now.id && { conversation: now.id }), text, context }, { signal: mine.stop.signal });
    await readEvents(answer, ({ event, data }) => {
      const one: Event = { event, data: JSON.parse(data) };
      if (run !== mine) return;
      if (event === "start") return change({ id: String(one.data.conversation) });
      if (event === "error" && one.data.code === "signed_out") return end(true);
      if (event === "done") complete = true;
      queue.push(one);
      timer ??= setTimeout(flush, 40);
    });
    flush();
    if (run !== mine) return;
    if (!complete) await lost();
  } catch (e) {
    flush();
    if (run !== mine) return;
    if (e instanceof ApiError) {
      // nothing was asked, so the question goes back to where it was typed
      const over = e.code === "conversation_gone";
      change({ items: now.items, id: over ? undefined : now.id, over: over || now.over, draft: chat.get().draft || text, problem: { code: e.code, text: refusal(e) } });
    } else await lost();
  } finally {
    if (run === mine) {
      run = null;
      change({ running: false });
    }
  }
}

function refusal(e: ApiError) {
  return say(e, {
    unreachable: "The gateway does not answer. Your question is still here, try again in a moment.",
    conversation_gone: "This chat is over, it was not used for a while. Your question starts a new one when you send it again.",
    ask_off: "Ask AI was switched off.",
    ask_no_key: "The key Ask AI used is gone, or it no longer names its accounts one by one. An owner can pick another in Settings.",
    count_failed: "The gateway can't save how often people ask, so Ask AI takes no questions for now. Its disk may be full or read-only.",
    answer_running: "Another answer is still being written, maybe in another tab. Try again when it is done.",
  });
}

/** The line broke in the middle. The gateway may have more than what came through */
async function lost() {
  const { id } = chat.get();
  const mine = run;
  if (id) await look().catch(() => null);
  if (run !== mine) return;
  change({ items: [...chat.get().items, { type: "error", code: "lost", message: "The connection was lost. What you see is what came through." }] });
}

export function stop() {
  if (!run) return;
  run.stop.abort();
  run = null;
  change({ running: false, items: [...chat.get().items, { type: "note", text: "Stopped." }] });
}

/** Reads the conversation from the gateway again */
export async function look(id = chat.get().id) {
  if (!id) return;
  const before = chat.get();
  const mine = run;
  const got = await api.get<{ id: string; running: boolean; items: ServerItem[] }>(`/ask/conversations/${part(id)}`);
  // something else was started or closed while this was read
  if (chat.get().id !== before.id || run !== mine) return;
  const known = new Map(chat.get().items.flatMap((one) => (one.type === "card" ? [[one.card.id, one]] : [])));
  change({ id: got.id, items: got.items.map((one) => fromServer(one, known)) });
}

/** An item as the gateway keeps it, with what this tab knows of its cards */
export function fromServer(one: ServerItem, known: Map<string, Item> = new Map()): Item {
  if (one.type === "card") return { ...known.get(one.card.id), type: "card", card: one.card };
  if (one.type === "note") return { type: "note", text: one.message || "The beginning of this conversation is no longer kept." };
  return one;
}

let restored = false;

/** After a reload of the page: goes on where it was */
export async function restore(overview: Overview) {
  if (restored) return;
  restored = true;
  // someone without the right gets may_ask: false and nothing else
  const newest = overview.conversations?.[0];
  const now = chat.get();
  if (!newest || now.id || now.items.length || run) return;
  await look(newest.id).catch(() => null);
}

/** Ends this conversation, also at the gateway */
export function newChat() {
  const { id, draft } = chat.get();
  run?.stop.abort();
  run = null;
  chat.set({ ...empty, draft });
  if (id) void api.delete(`/ask/conversations/${part(id)}`).catch(() => null);
}

export const setDraft = (draft: string) => change({ draft, problem: undefined });

export function setCard(id: string, next: { card?: Partial<Card>; said?: string; undone?: boolean }) {
  change({ items: chat.get().items.map((one) => (one.type === "card" && one.card.id === id ? { ...one, ...next, card: { ...one.card, ...next.card } } : one)) });
}

export type Secrets = { password?: string; admin_key?: string; confirm_name?: string };

export async function accept(card: Card, secrets: Secrets) {
  const body = { conversation: card.conversation, digest: card.digest, ...secrets };
  return api.post<{ result?: Record<string, unknown>; card?: Partial<Card> }>(`/ask/cards/${part(card.id)}/accept`, body);
}

export async function dismiss(card: Card) {
  try {
    await api.post(`/ask/cards/${part(card.id)}/dismiss`, { conversation: card.conversation });
    setCard(card.id, { card: { state: "dismissed" } });
  } catch (e) {
    // gone or over is as good as refused
    if (isCode(e, "card_gone", "card_used", "card_expired")) setCard(card.id, { card: { state: "dismissed", ...cardOf(e) } });
    else throw e;
  }
}

/** The card next to a refusal */
export const cardOf = (e: ApiError) => (e.data.card ?? {}) as Partial<Card>;

// nothing of one person stays for the next
session.watch(() => {
  if (session.get().state !== "out") return;
  run?.stop.abort();
  run = null;
  restored = false;
  chat.set(empty);
});
