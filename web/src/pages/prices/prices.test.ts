import { describe, expect, test } from "bun:test";
import type { Offer } from "./data";
import { elsewhere, otherWords, pick, scaleOf, sellerOf, sizeOf, sizes, stateOf, typed } from "./logic";

const offer = (o: Partial<Offer>): Offer => ({ seller: "acme-ai", model: "ds", seller_model: "maker/deepseek-v4.1-uncensored", state: "active", ...o });

describe("the size of a session", () => {
  test("comes from the address", () => {
    expect(sizeOf("long")).toEqual({ ready: "long", size: sizes.long });
    expect(sizeOf("5-0-7")).toEqual({ ready: "own", size: { new: 5, reread: 0, written: 7 } });
  });
  test("is a day for anything odd", () => {
    for (const text of [null, "", "toString", "1-2", "0-0-0", "-1-2-3", "1-2-9999999999999999"]) expect(sizeOf(text).ready).toBe("day");
  });
  test("can be typed as people write it", () => {
    expect(["40 million", "1.5M", "300k", "300,000", "0", "2b"].map(typed)).toEqual([40_000_000, 1_500_000, 300_000, 300_000, 0, 2_000_000_000]);
    for (const text of ["", "many", "-1", "1e9", "5 apples", "99999b"]) expect(typed(text)).toBeNull();
  });
});

describe("the list", () => {
  const a = offer({});
  const b = offer({ seller: "example", upstream_host: "api.example.com", model: "ds-2", seller_model: "deepseek-v4-1-uncensored", state: "off" });
  test("finds all words in any order, whatever the dots and dashes", () => {
    expect(pick([a, b], { words: "Uncensored deepseek4", seller: "", only: false })).toEqual([]);
    expect(pick([a, b], { words: "Uncensored deepseek-v4-1", seller: "", only: false })).toEqual([a, b]);
  });
  test("keeps one seller, and what can answer", () => {
    expect(pick([a, b], { words: "", seller: "example", only: false })).toEqual([b]);
    expect(pick([a, b], { words: "", seller: "", only: true })).toEqual([a]);
  });
  test("knows the same model at another seller", () => {
    const free = offer({ seller_model: "maker/deepseek-v4.1-uncensored:free" });
    expect(elsewhere([a, b, free, offer({ seller_model: "maker/other" }), offer({ seller_model: "maker/deepseek-v4.1-uncensored:thinking" })], a)).toEqual([b, free]);
  });
  test("names the seller, not the way it is asked", () => {
    expect(sellerOf(offer({ seller: "claude" }))).toEqual({ name: "Claude", host: "" });
    expect(sellerOf(offer({ seller: "claude", upstream_host: "api.pool.example.org" }))).toEqual({ name: "pool.example.org", host: "" });
    expect(sellerOf(b)).toEqual({ name: "example", host: "api.example.com" });
  });
  test("offers other words only when they find something", () => {
    const words = otherWords([a, offer({ seller_model: "ds-abliterated" })], "ds uncensored");
    expect(words).toEqual({ word: "uncensored", found: [{ words: "ds abliterated", count: 1 }, { words: "abliterated", count: 1 }, { words: "ds", count: 2 }] });
    expect(otherWords([a], "maple")).toBeNull();
    expect(otherWords([offer({ seller_model: "x" })], "maple uncensored")).toBeNull();
  });
  test("says a state it does not know as one that can't answer", () => {
    expect(stateOf(offer({ state: "limit_reached", until: "x" }), () => "21:40")).toEqual({ tone: "full", text: "Limit until 21:40" });
    expect(stateOf(offer({ state: "plan_ended", until: "x" }), () => "21:40")).toEqual({ tone: "out", text: "Plan ended" });
    expect(stateOf(offer({ state: "constructor" }), String).text).toBe("Can't answer now");
  });
});

describe("the scale", () => {
  const costs = (...all: (string | undefined)[]) => scaleOf(all.map((session_usd) => offer({ session_usd })));
  test("leaves out what is free and what has no price", () => {
    expect(costs("0", undefined, "2", "4")).toEqual({ least: 2, top: 4, many: true, cut: false });
    expect(costs("0", undefined)).toEqual({ least: 0, top: 0, many: false, cut: false });
  });
  test("is not flattened by one very dear offer", () => {
    expect(costs("1", "2", "3", "4", "5", "900")).toEqual({ least: 1, top: 5, many: true, cut: true });
  });
});
