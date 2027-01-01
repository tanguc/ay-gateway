import { expect, test } from "bun:test";
import { kept } from "./reading";

const rows = (text: string) => text.split("").map((id) => ({ id, n: 0 }));
const after = (old: string, now: string) => kept(rows(old), rows(now), (one) => one.id).map((one) => one.id).join("");

test("new rows come on top, and a full page drops none that somebody reads", () => {
  expect(after("cba", "dcb")).toBe("dcba");
  expect(after("cba", "fed")).toBe("fed");
  expect(after("", "ba")).toBe("ba");
});

test("a row that is the newest again keeps its place until somebody is back at the top", () => {
  expect(after("dcba", "bedc")).toBe("edcba");
  expect(kept([{ id: "a", n: 1 }], [{ id: "a", n: 2 }], (one) => one.id)).toEqual([{ id: "a", n: 2 }]);
});

test("older rows go to the end", () => {
  expect(after("fed", "gfedcb")).toBe("gfedcb");
});
