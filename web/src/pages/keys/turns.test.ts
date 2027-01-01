import { describe, expect, test } from "bun:test";
import type { Account } from "@/api/accounts";
import { type Answers, type Key, type KeyList, type Order, reachOf } from "@/api/keys";
import { rowsOf } from "./logic";
import { answersLine, balance, bodyOf, canFollow, changes, type Draft, draftOf, evenShares, followersOf, missing, move, nextFor, pick, reachOfDraft, refusals, repairs, sameDraft, saveBody, seenOf, sentence, setOrder, sharesNow, step, turnsOf } from "./turns";

const account = (name: string, more: Partial<Account> = {}) => ({ id: `${name}.json`, kind: "plan", provider: "claude", name, enabled: true, state: "active", limits: [], account_ids: [`${name}.json`], ...more }) as Account;
const key = (name: string, answers: Partial<Answers> = {}, more: Partial<Key> = {}) => {
  const all = answers.accounts ?? [{ id: "acme-main.json" }];
  return { name, scope: "main", accounts: all.map(({ id }) => ({ id, provider: "claude", disabled: false })), key_list: [{ fingerprint: name, present: true }], state: "active", rules: null, answers: { order: "gateway", accounts: all, same_as: "", followed_by: [], ...answers }, ...more } as Key;
};
const list = (consumers: Key[], accounts: Account[] = []) => ({ consumers, unnamed_list: [], default_scope: "main", accounts: accounts.map(({ id, provider }) => ({ id, provider, disabled: false, scope: "main" })), gateway_key: "first" }) as unknown as KeyList;
const main = account("acme-main");
const second = account("acme-second");
const third = account("acme-third");
const out = (name: string) => account(name, { state: "needs_sign_in" });
const turns = (accounts: Account[], shares: number[] = []) => turnsOf(rowsOf(list([key("bot", { accounts: accounts.map((a, i) => ({ id: a.id, share: shares[i] })) })], accounts), accounts, [])[0]!);
const says = (order: Order, accounts: Account[], shares?: number[]) => sentence(turns(accounts, shares), order);
const draft = (more: Partial<Draft> = {}): Draft => ({ same: null, ids: ["a", "b", "c"], order: "by-share", shares: { a: "50", b: "30", c: "20" }, ...more });
const none = { on: false, models: [] };
const quiet = { was: none, now: none };
const name = (id: string) => id.toUpperCase();

describe("the sentence", () => {
  test("one after the other", () => {
    expect(says("fill-first", [main, second])).toBe("acme-main answers. When it is at its limit, acme-second goes on.");
    expect(says("fill-first", [main, second, third])).toBe("acme-main answers. When it is at its limit, acme-second goes on, then acme-third.");
    expect(says("fill-first", [out("acme-main"), second, third])).toBe("acme-second answers, because acme-main is signed out. When it is at its limit, acme-third goes on.");
    // one behind the first is no reason for it
    expect(says("fill-first", [main, out("acme-second"), third])).toBe("acme-main answers. When it is at its limit, acme-third goes on.");
  });
  test("in turn, by share, as the gateway does", () => {
    expect(says("in-turn", [main, second])).toBe("acme-main and acme-second take turns. When one is at its limit, the other goes on.");
    expect(says("by-share", [main, second, third], [50, 30, 20])).toBe("acme-main gets 50% of the requests, acme-second 30% and acme-third 20%. When one is at its limit, the others go on.");
    expect(says("by-share", [main, out("acme-second"), third], [50, 30, 20])).toContain("acme-main gets 50 of 70 requests, acme-third 20 of 70.");
    expect(says("gateway", [main, second])).toBe("The gateway picks acme-main or acme-second. When one is at its limit, the other goes on.");
  });
  test("one, none, and nobody who can", () => {
    expect(says("gateway", [main])).toBe("acme-main answers. When it is at its limit, requests are refused.");
    expect(sentence(turns([main]), "gateway", true)).toBe("acme-main answers.");
    expect(says("by-share", [main, second], [100, 0])).toBe("acme-main answers. When it is at its limit, requests are refused.");
    expect(sentence([], "gateway")).toBe("No account. Every request is refused.");
    expect(says("in-turn", [out("acme-main"), account("acme-second", { state: "limit_reached" })])).toBe("Nobody can answer now: acme-main is signed out and acme-second is at its limit. Requests are refused.");
    const ended = account("acme-main", { state: "plan_ended" });
    expect(says("gateway", [ended])).toBe("Nobody can answer now: acme-main has an ended plan. Requests are refused.");
    expect(says("fill-first", [ended, second])).toBe("acme-second answers, because acme-main has an ended plan. When it is at its limit, requests are refused.");
  });
  test("another kind of account goes on only for the models it has", () => {
    expect(says("fill-first", [main, account("other", { provider: "codex" })])).toBe("acme-main answers. When it is at its limit, other goes on, for the models it has.");
  });
});

test("accounts stay in the order they answer, also one that is gone", () => {
  const k = key("bot", { order: "fill-first", accounts: [{ id: "acme-second.json" }, { id: "gone.json" }, { id: "acme-main.json" }] });
  const row = rowsOf(list([{ ...k, accounts: ["acme-main.json", "acme-second.json"].map((id) => ({ id, provider: "claude", disabled: false })) }], [main, second]), [main, second], [])[0]!;
  expect(turnsOf(row).map((t) => [t.name, t.gone])).toEqual([["acme-second", false], ["gone", true], ["acme-main", false]]);
  expect(reachOf(k).map((a) => a.id)).toEqual(["acme-second.json", "gone.json", "acme-main.json"]);
});

test("moving stops at the ends", () => {
  const three = ["x", "y", "z"];
  expect(move(three, 0, 1)).toEqual(["y", "x", "z"]);
  expect(move(three, 0, -1)).toBe(three);
  expect(move(three, 2, 1)).toBe(three);
});

describe("shares", () => {
  test("are whole and add up to 100", () => {
    for (const n of [1, 2, 3, 7, 30]) expect(evenShares(n).reduce((x, y) => x + y, 0)).toBe(100);
  });
  test("a step gives and takes in proportion", () => {
    expect(balance([50, 50], 0, 51)).toEqual([51, 49]);
    expect(balance([50, 30, 20], 0, 60)).toEqual([60, 24, 16]);
    expect(balance([20, 20, 20, 20, 20], 2, 21)).toEqual([20, 20, 21, 20, 19]);
    expect(balance([10, 30, 60], 2, 50)).toEqual([13, 37, 50]);
    expect(sharesNow(step(draft(), [50, 30, 20], "a", 40))).toEqual([40, 36, 24]);
  });
  test("always from 0 to 100, and nobody shrinks when there is more to give", () => {
    for (const base of [[70, 30], [34, 33, 33], [97, 1, 1, 1, 0], [20, 20, 20, 20, 20], [1, 2, 3, 5, 89]]) {
      for (let at = 0; at < base.length; at++) {
        let before = balance(base, at, 100);
        for (let value = 99; value >= 0; value--) {
          const now = balance(base, at, value);
          expect(now[at]).toBe(value);
          expect(now.reduce((a, b) => a + b)).toBe(100);
          expect(now.every((n, i) => Number.isInteger(n) && n >= 0 && (i === at || n >= before[i]!))).toBe(true);
          before = now;
        }
        // up and down again, however far
        expect(balance(base, at, base[at]!)).toEqual(base);
      }
    }
  });
  test("a step stops at the ends and puts a wrong sum right", () => {
    expect(balance([100, 0, 0], 0, 101)).toEqual([100, 0, 0]);
    expect(balance([0, 60, 40], 0, -1)).toEqual([0, 60, 40]);
    // the others have nothing to go by, so they get the same
    expect(balance([100, 0, 0], 0, 90)).toEqual([90, 5, 5]);
    expect(balance([100], 0, 40)).toEqual([100]);
    expect(balance([71, 25, 25], 0, 72)).toEqual([72, 14, 14]);
    expect(balance([Number.NaN, 0, 30], 0, 1)).toEqual([1, 0, 99]);
  });
  test("one account more or less keeps the sum", () => {
    const more = pick(draft(), ["a", "b", "c", "d"]);
    expect(more.ids).toEqual(["a", "b", "c", "d"]);
    expect(sharesNow(more).reduce((x, y) => x + y)).toBe(100);
    expect(sharesNow(more)[3]).toBe(25);
    expect(sharesNow(pick(draft(), ["a", "c"]))).toEqual([71, 29]);
    expect(sharesNow(pick(draft(), ["b"]))).toEqual([100]);
    expect(pick(draft({ order: "in-turn", shares: {} }), ["a"]).shares).toEqual({});
  });
  test("by share starts even, and keeps what was there", () => {
    expect(sharesNow(setOrder(draft({ order: "gateway", shares: {} }), "by-share"))).toEqual([34, 33, 33]);
    expect(sharesNow(setOrder(draft({ order: "gateway" }), "by-share"))).toEqual([50, 30, 20]);
  });
});

test("what stops a save", () => {
  expect(missing(draft())).toBe("");
  expect(missing(draft({ ids: [] }))).toBe("Pick at least one account");
  expect(missing(draft({ same: "" }))).toBe("Pick a key");
  expect(missing(draft({ same: "laptop", ids: [] }))).toBe("");
  expect(missing(draft({ shares: { a: "50", b: "30", c: "" } }))).toContain("add up to 100. Now they are 80");
  expect(missing(draft({ shares: { a: "50", b: "30.5", c: "19.5" } }))).not.toBe("");
});

test("only what the gateway takes is sent", () => {
  expect(bodyOf(draft())).toEqual({ accounts: [{ id: "a", share: 50 }, { id: "b", share: 30 }, { id: "c", share: 20 }], order: "by-share" });
  expect(bodyOf(draft({ order: "in-turn" }))).toEqual({ accounts: ["a", "b", "c"], order: "in-turn" });
  expect(bodyOf(draft({ same: "laptop" }))).toEqual({ same_as: "laptop" });
  // the gateway's own key takes no order
  expect(bodyOf(draft({ order: "gateway" }), true)).toEqual({ accounts: ["a", "b", "c"] });
});

test("what a save changes", () => {
  const was = draft({ order: "fill-first" });
  expect(changes(was, was, quiet, name)).toEqual([]);
  expect(changes(was, { ...was, ids: ["b", "a", "d"] }, quiet, name)).toEqual(["D is added.", "C stops at once for this key.", "One after the other: B, then A, then D."]);
  expect(changes(was, draft(), quiet, name)).toEqual(["By share: A 50%, B 30% and C 20%."]);
  expect(changes(was, { ...was, same: "laptop" }, quiet, name)).toEqual(["It uses the same accounts as laptop from now on, and follows every change there."]);
  expect(changes({ ...was, same: "laptop" }, was, quiet, name)).toEqual(["It no longer follows laptop."]);
  expect(changes(was, was, { was: none, now: { on: true, models: ["m"] } }, name)).toEqual(["When none of them can serve a model, m answers in its place."]);
  // the order of a list says nothing when the gateway picks
  expect(changes(draft({ order: "gateway" }), draft({ order: "gateway", ids: ["b", "a", "c"] }), quiet, name)).toEqual([]);
});

describe("next models", () => {
  const on = { on: true, models: ["small"] };
  const off = { on: false, models: ["small"] };
  const two = draft({ ids: ["a", "b"], order: "in-turn", shares: {} });
  const asGateway = { ...two, order: "gateway" as const };

  test("one account gets an order with them, which nobody has to pick", () => {
    const one = draft({ ids: ["a"], order: "gateway", shares: {} });
    expect(saveBody(one, { was: none, now: on })).toEqual({ accounts: ["a"], order: "fill-first", next_models: on });
    expect(saveBody(one, { was: none, now: on }, false)).toEqual({ order: "fill-first", next_models: on });
    // keys changed together keep their own
    expect(saveBody(one, { was: on, now: on })).toEqual({ accounts: ["a"], order: "fill-first" });
    expect(saveBody(one, quiet)).toEqual({ accounts: ["a"], order: "gateway" });
  });
  test("the order of the gateway turns them off, and the sheet says so", () => {
    expect(nextFor(asGateway, on).on).toBe(false);
    expect(nextFor(two, on)).toBe(on);
    expect(saveBody(asGateway, { was: on, now: on })).toEqual({ accounts: ["a", "b"], order: "gateway", next_models: { on: false } });
    expect(saveBody(asGateway, { was: off, now: off })).toEqual({ accounts: ["a", "b"], order: "gateway" });
    expect(changes(two, asGateway, { was: on, now: on }, name)).toContain("Nothing answers in the place of a model that can't be served: the order of the gateway has no other models to go on with.");
  });
  test("only what is changed is sent", () => {
    expect(saveBody(two, { was: on, now: off }, false)).toEqual({ next_models: off });
    expect(saveBody(two, { was: on, now: on })).toEqual({ accounts: ["a", "b"], order: "in-turn" });
    expect(saveBody({ ...two, same: "laptop" }, { was: on, now: off })).toEqual({ same_as: "laptop" });
  });
});

test("the same once more helps where the config file was changed by hand", () => {
  const laptop = key("laptop", { followed_by: ["phone"] });
  const phone = key("phone", { same_as: "laptop", differs: true });
  const odd = key("laptop", { followed_by: ["phone"], differs: true });
  expect(repairs(key("bot"), list([]))).toBe(false);
  expect(repairs(key("bot", { differs: true }), list([]))).toBe(true);
  // the pin of the follower is off: either of them
  expect(repairs(laptop, list([laptop, phone]))).toBe(true);
  expect(repairs(phone, list([laptop, phone]))).toBe(true);
  // that of the key it follows is: only that one
  expect(repairs(phone, list([odd, phone]))).toBe(false);
  expect(repairs(odd, list([odd, phone]))).toBe(true);
});

test("a change of somebody else shows, and one that is none does not", () => {
  const was = key("bot", { order: "in-turn", accounts: [{ id: "a" }, { id: "b" }] });
  expect(seenOf({ answers: { ...was.answers!, followed_by: ["phone"], next_models: { on: false, models: [] } } })).toBe(seenOf(was));
  for (const more of [{ order: "fill-first" as const }, { accounts: [{ id: "b" }, { id: "a" }] }, { next_models: { on: true, models: ["m"] } }, { same_as: "laptop" }, { accounts: [{ id: "a", share: 100 }] }]) {
    expect(seenOf({ answers: { ...was.answers!, ...more } })).not.toBe(seenOf(was));
  }
  expect(seenOf(undefined)).toBe("");
});

test("every refusal of a key to follow has its own words", () => {
  const texts = ["cannot_be_followed", "follows_another", "follows_itself", "followed"].map((code) => refusals[code]);
  expect(new Set(texts).size).toBe(4);
  expect(texts.every(Boolean)).toBe(true);
});

describe("a key that follows another one", () => {
  const laptop = key("laptop", { order: "fill-first", accounts: [{ id: "acme-main.json" }, { id: "acme-second.json" }], followed_by: ["phone"] });
  const phone = key("phone", { ...laptop.answers, same_as: "laptop", followed_by: [] });
  const all = list([phone, laptop, key("bot"), key("first"), key("team", {}, { template: "team" }), key("bare", {}, { state: "no_accounts" })]);

  test("only keys with accounts of their own can be followed", () => {
    expect(canFollow(all, ["bot"]).map((k) => k.name)).toEqual(["laptop"]);
    expect(canFollow(all).map((k) => k.name)).toEqual(["bot", "laptop"]);
    // one that is followed can't follow
    expect(canFollow(all, ["laptop"])).toEqual([]);
    expect(canFollow(undefined)).toEqual([]);
  });
  test("its form starts with the tie, and keeps a copy for when that ends", () => {
    const now = draftOf(phone);
    expect(now).toMatchObject({ same: "laptop", ids: ["acme-main.json", "acme-second.json"], order: "fill-first" });
    expect(sameDraft(now, { ...now, same: null })).toBe(false);
    expect(bodyOf({ ...now, same: null })).toEqual({ accounts: ["acme-main.json", "acme-second.json"], order: "fill-first" });
    expect(reachOfDraft({ ...now, ids: [] }, all)).toEqual(["acme-main.json", "acme-second.json"]);
    expect(followersOf({ key: laptop })).toEqual(["phone"]);
  });
});

test("the accounts of a key in one line", () => {
  const accounts = [{ id: "a", share: 80 }, { id: "b", share: 20 }];
  expect(answersLine({ order: "by-share", accounts }, name)).toBe("A 80% and B 20%");
  expect(answersLine({ order: "fill-first", accounts }, name)).toBe("A, then B");
  // for someone who does not see accounts
  expect(answersLine({ order: "gateway", accounts: [{ id: "" }, { id: "" }] }, name)).toBe("2 accounts");
  expect(answersLine(undefined, name)).toBe("No account");
});
