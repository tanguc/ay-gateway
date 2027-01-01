import { afterEach, describe, expect, test } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { readdirSync, readFileSync } from "node:fs";
import type { AccountsAnswer } from "./accounts";
import { isOver, news, patches, Reader, reads, withCounts, withLimits } from "./events";
import type { KeyList } from "./keys";

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const ends: (() => void)[] = [];
afterEach(() => {
  for (const one of ends.splice(0)) one();
});

/** A page with these queries open. Each answer says how often it was asked */
function page(open: unknown[][], took = 0) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  const asked: Record<string, number> = {};
  for (const queryKey of open) {
    const name = queryKey.slice(0, 2).join(" ");
    const observer = new QueryObserver(client, {
      queryKey,
      queryFn: async () => {
        asked[name] = (asked[name] ?? 0) + 1;
        await wait(took);
        return asked[name];
      },
    });
    ends.push(observer.subscribe(() => {}));
  }
  const reader = new Reader(client, 40);
  ends.push(() => (reader.stop(), client.clear()));
  return { client, asked, reader };
}

describe("what is read again", () => {
  test("only what changed, and only what is on screen", async () => {
    const { client, asked, reader } = page([["accounts"], ["history"], ["settings", "routing"]]);
    client.setQueryData(["models", ""], "old");
    await wait(5);
    reader.changed(["history"]);
    await wait(10);
    expect(asked).toEqual({ accounts: 1, history: 2, "settings routing": 1 });
    reader.changed(["config"]);
    await wait(10);
    expect(asked).toEqual({ accounts: 2, history: 2, "settings routing": 2 });
    // nobody looks at it, so it only counts as old
    expect(client.getQueryState(["models", ""])?.isInvalidated).toBe(true);
  });

  test("many changes at once are one read, and the last one is never lost", async () => {
    const { asked, reader } = page([["history"]], 15);
    await wait(20);
    for (let i = 0; i < 50; i++) {
      reader.changed(["history"]);
      await wait(1);
    }
    await wait(150);
    // one at once, then one in every pause
    expect(asked.history).toBeGreaterThanOrEqual(3);
    expect(asked.history).toBeLessThanOrEqual(5);
    const before = asked.history;
    reader.changed(["history"]);
    await wait(5);
    reader.changed(["history"]); // while the one before is on its way
    await wait(150);
    expect(asked.history).toBe(before! + 2);
  });

  test("a first answer from before the change is asked for again", async () => {
    const { asked, reader } = page([["history"]], 20);
    await wait(5);
    reader.changed(["history"]);
    await wait(60);
    expect(asked.history).toBe(2);
  });

  test("days that are over stay as they are", () => {
    const today = "2026-01-10";
    expect(isOver(["usage", "stats", { from: "2026-01-09", to: "2026-01-09" }], today)).toBe(true);
    expect(isOver(["usage", "stats", { from: "2026-01-01", to: today }], today)).toBe(false);
    expect(isOver(["usage", "stats", { to: new Date(Date.now() - 3600_000).toISOString() }], today)).toBe(true);
    expect(isOver(["usage", "stats", { to: new Date().toISOString() }], today)).toBe(false);
    expect(isOver(["usage", "day", "2026-01-09"], today)).toBe(true);
    expect(isOver(["usage", "apps", "since"], today)).toBe(true);
    expect(isOver(["usage", "apps", "laptop"], today)).toBe(false);
    expect(isOver(["accounts"], today)).toBe(false);
  });

  test("marks are compared, also after a break", () => {
    expect(news(null, { a: "1", b: "1" })).toEqual(["a", "b"]);
    expect(news({ a: "1", b: "1" }, { a: "1", b: "2" })).toEqual(["b"]);
  });
});

test("every query of the back office is in the list, or is left out on purpose", () => {
  const alone = ["zone", "ask", "ask models"]; // the time zone, and a conversation that this page leads itself
  const files = readdirSync(`${import.meta.dir}/..`, { recursive: true }).map(String).filter((name) => /\.tsx?$/.test(name) && !/\.test\./.test(name));
  const found = new Set<string>();
  for (const name of files) for (const [, words] of readFileSync(`${import.meta.dir}/../${name}`, "utf8").matchAll(/queryKey: \[((?:"[\w-]+"(?:, )?)+)/g)) found.add(words!.replace(/[",]+/g, " ").trim().replace(/\s+/g, " "));
  found.delete("");
  expect(found.size).toBeGreaterThan(20);
  const known = (words: string) => alone.includes(words) || reads.some(([key]) => key.every((word, i) => words.split(" ")[i] === word));
  expect([...found].filter((words) => !known(words))).toEqual([]);
});

test("the parts that move alone", () => {
  const plan = { id: "a.json", kind: "plan", limits: [{ window: "7d", used_percent: 4 }] };
  const answer = { accounts: [plan, { id: "acme/0", kind: "bought_key", limits: [] }], groups: [] } as unknown as AccountsAnswer;
  const now = withLimits(answer, { "a.json": [{ window: "7d", used_percent: 5 }] });
  expect(now.accounts[0]).toMatchObject({ kind: "plan", limits: [{ used_percent: 5 }] });
  expect(now.accounts[1]).toBe(answer.accounts[1]!);
  // the window started anew, so nothing is known of it
  expect(withLimits(answer, {}).accounts[0]).toMatchObject({ limits: [] });

  const list = { consumers: [{ name: "bot", last_used_at: "1" }, { name: "new" }], unnamed_list: [{ fingerprint: "ab", usage_name: "unnamed:ab" }] } as unknown as KeyList;
  const counted = withCounts(list, { last_used_at: { bot: "2", "unnamed:ab": "3" }, use: {} });
  expect([counted.consumers[0]!.last_used_at, counted.consumers[1]!.last_used_at, counted.unnamed_list[0]!.last_used_at]).toEqual(["2", undefined, "3"]);
  expect(patches.map((one) => one.key[0])).toEqual(["accounts", "keys"]);
});
