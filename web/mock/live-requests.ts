import type { RequestLine } from "../src/api/live";
import { accountList, bought } from "./data";
import { rng } from "./lib";

// The requests of the live view, as they come and go in a small gateway. The same
// at every start, so a screenshot is too. Nobody asks for anything here: a request
// is made with its end, and shown as far as the time has come.

type Session = {
  key: string;
  app?: string;
  /** null: no account can take it */
  account: string | null;
  models: string[];
  /** 1 is a large request of an agent */
  size: number;
  /** seconds a request takes, and between two of them */
  long: [number, number];
  pause: [number, number];
  /** how much of the time it works */
  busy: number;
  fails?: number;
  /** every so many requests the first account is at its limit, and this one goes on */
  then?: string;
  refused?: string;
};

const [work, personal, client, codex, codexOwn] = ["claude-work.json", "claude-personal.json", "claude-client.json", "codex-work.json", "codex-personal.json"];
const [opus, sonnet, haiku, luna, mini] = ["claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5", "gpt-6-luna", "gpt-6-luna-mini"];
const agent = { key: "laptop", app: "claude-code", account: work };

const sessions: Session[] = [
  { ...agent, models: [opus], size: 1, long: [9, 48], pause: [1, 6], busy: 0.85, then: codex },
  { ...agent, models: [opus], size: 0.9, long: [9, 48], pause: [1, 6], busy: 0.75 },
  { ...agent, models: [opus], size: 1.1, long: [9, 40], pause: [1, 6], busy: 0.6 },
  { ...agent, models: [sonnet], size: 0.7, long: [5, 25], pause: [1, 5], busy: 0.7 },
  { ...agent, models: [haiku], size: 0.16, long: [2, 6], pause: [2, 12], busy: 0.7 },
  { ...agent, app: "codex", account: codex, models: [luna], size: 0.8, long: [6, 50], pause: [2, 9], busy: 0.6 },
  { key: "acme-ci", app: "claude-code", account: work, models: [sonnet], size: 0.1, long: [4, 18], pause: [2, 10], busy: 0.7, fails: 0.08 },
  { key: "acme-ci", app: "claude-code", account: work, models: [sonnet], size: 0.1, long: [4, 18], pause: [2, 10], busy: 0.4, fails: 0.05 },
  { key: "bot", app: "openai-node", account: bought, models: ["acme-large-1"], size: 0.05, long: [2, 9], pause: [3, 14], busy: 0.9 },
  { key: "bot", app: "openai-node", account: bought, models: ["acme-large-1"], size: 0.05, long: [2, 9], pause: [4, 18], busy: 0.7 },
  { key: "family-app", app: "openai-node", account: codexOwn, models: [mini], size: 0.05, long: [2, 12], pause: [6, 26], busy: 0.7 },
  { key: "family-app", app: "openai-node", account: personal, models: [haiku], size: 0.1, long: [2, 9], pause: [8, 30], busy: 0.6 },
  { key: "docs-search", app: "openai-python", account: bought, models: ["acme-embed"], size: 0.02, long: [0.4, 2], pause: [3, 11], busy: 0.8 },
  { key: "phone", app: "acme-chat", account: codex, models: [luna], size: 0.08, long: [5, 22], pause: [6, 40], busy: 0.4 },
  { key: "client-demo", app: "opencode", account: client, models: [haiku], size: 0.05, long: [2, 7], pause: [10, 40], busy: 0.5 },
  { key: "client-demo", app: "opencode", account: null, models: [haiku], size: 0, long: [0, 0], pause: [60, 170], busy: 1, refused: "daily_token_limit_reached" },
  // a program the gateway does not know
  { key: "photo-tagger", account: null, models: ["(unknown)"], size: 0, long: [0, 0], pause: [28, 75], busy: 1, refused: "no_account" },
];

type Made = Session & { id: string; start: number; end: number; model: string; bad?: [reason: string, status: number]; /** when `then` takes over */ moves?: number; use: number[] };

const faults: [string, number][] = [["rate_limited", 429], ["overloaded", 529], ["timeout", 504]];
const minute = 60_000;

const accounts = new Map(accountList().flatMap((a) => a.account_ids.map((id) => [id, { account_ref: Bun.hash(id).toString(16), account_name: a.name, provider: a.provider }])));

export class Requests {
  #dice = rng(7);
  #made: Made[] = [];
  #next: { session: Session; at: number; until: number }[];
  #count = 0;

  /** From `from` on, and no new one after `stop` */
  constructor(from: number, private stop = Infinity, all = sessions) {
    this.#next = all.map((session, i) => ({ session, at: from + 800 + this.#dice() * ((i % 5) + 1) * 4000, until: from + (2 + this.#dice() * 5) * minute }));
  }

  #between = ([a, b]: [number, number]) => (a + (b - a) * this.#dice() ** 1.7) * 1000;

  /** One that takes longer than the chart shows */
  long(start: number, end: number) {
    this.#make(sessions[1]!, start, end);
  }

  #make(session: Session, start: number, end: number) {
    const dice = this.#dice;
    const bad: Made["bad"] = session.refused ? [session.refused, session.refused === "no_account" ? 503 : 429] : dice() < (session.fails ?? 0.004) ? faults[Math.floor(dice() * faults.length)] : undefined;
    const k = bad ? 0 : session.size * (0.5 + dice());
    const use = [1400 * k * (0.2 + dice()), 1900 * k * (0.3 + dice()), session.app === "openai-python" ? 0 : 11_000 * k * (0.3 + dice())];
    const reads = use[2]! * (20 + 30 * dice());
    const moves = session.then && ++this.#count % 4 === 0 && end - start > 6000 ? start + 3000 : undefined;
    this.#made.push({ ...session, id: Bun.hash(`${session.key} ${start} ${this.#made.length}`).toString(16), start, end, model: session.models[Math.floor(dice() * session.models.length)]!, bad, moves, use: [...use, reads].map(Math.round) });
  }

  #go(t: number) {
    for (const one of this.#next) {
      const { session } = one;
      while (one.at <= t && one.at < this.stop) {
        const end = one.at + this.#between(session.long);
        this.#make(session, one.at, end);
        one.at = Math.max(end, one.at + 200) + this.#between(session.pause);
        if (one.at > one.until) {
          one.at += (1 - session.busy) * (2 + 5 * this.#dice()) * minute;
          one.until = one.at + (1.5 + this.#dice() * 5) * minute;
        }
      }
    }
    this.#made = this.#made.filter((r) => r.end > t - 6 * minute);
  }

  /** All that run at this time, and those that ended in the 5 minutes before it */
  at(t: number): RequestLine[] {
    this.#go(t);
    return this.#made.filter((r) => r.start <= t && r.end > t - 5 * minute).sort((a, b) => a.start - b.start).map((r) => line(r, t));
  }
}

function line(r: Made, t: number): RequestLine {
  const done = r.end <= t;
  const id = r.moves && r.moves <= t ? r.then! : r.account;
  const account = id && r.start + 300 <= t ? accounts.get(id) : undefined;
  const [input = 0, output = 0, write = 0, reads = 0] = r.use;
  // what acme-ai costs is not known
  const price = r.account !== bought && !r.bad && { cost_usd: ((input + output + write) * 6e-6 + reads * 4e-7).toFixed(6) };
  return {
    id: r.id,
    started_at: new Date(r.start).toISOString(),
    ...(done && { ended_at: new Date(r.end).toISOString() }),
    state: !done ? "running" : r.refused ? "refused" : r.bad ? "failed" : "ok",
    ...(done && (r.bad ? { reason: r.bad[0], status: r.bad[1] } : { status: 200 })),
    consumer: r.key,
    ...(r.app && { app: r.app }),
    ...account,
    model: r.moves && r.moves <= t ? luna : r.model,
    ...(done && { input_tokens: input, output_tokens: output, cache_write_tokens: write, cache_read_tokens: reads, ...price }),
  };
}

/** ?mock=many: as many as a gateway keeps. A key with 60 at once, and one for each name */
export const crowd = (names: string[]): Session[] => [
  ...Array.from({ length: 60 }, (_, i): Session => ({ ...agent, models: [[opus, sonnet, haiku, luna, mini][i % 5]!], size: 0.5, long: [3, 40], pause: [1, 6], busy: 1 })),
  ...sessions.slice(1),
  ...names.map((key, i): Session => ({ key, app: `app-${i % 30}`, account: [work, personal, codex, bought][i % 4]!, models: [[sonnet, haiku, luna, `acme-model-${i % 12}`][i % 4]!], size: 0.05, long: [1, 14], pause: [12, 60], busy: 1, fails: 0.02 })),
];
