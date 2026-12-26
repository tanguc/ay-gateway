import { expect, test } from "bun:test";
import { codeFrom, codeIn, waitingText } from "./computers";
import { type KeyList, usersText, withUsers } from "./keys";

test("a code is read however it is typed", () => {
  for (const typed of ["ABCD-EFGH", "abcd-efgh", " abcdefgh ", "ABCD EFGH"]) expect(codeFrom(typed)).toBe("ABCD-EFGH");
  for (const typed of ["", "ABCD", "ABCD-EFGHI", "ABCD/EFGH", "../people"]) expect(codeFrom(typed)).toBe("");
});

test("the code comes out of the address, and nothing else does", () => {
  expect(codeIn("#device=ABCD-EFGH")).toBe("ABCD-EFGH");
  expect(codeIn("#device=abcd%2Defgh")).toBe("ABCD-EFGH");
  expect(codeIn("#device=%E0%A4%A")).toBe("");
  expect(codeIn("#device=../../people")).toBe("");
  expect(codeIn("#join=ABCD-EFGH")).toBe("");
});

test("what a computer has not got yet, in plain words", () => {
  expect(waitingText([{ key: "claude-gmail", change: "new" }, { key: "work", change: "gone" }])).toBe("claude-gmail: new, work: taken away");
  expect(waitingText([{ key: "work", change: "something later" as "new" }])).toBe("work: changed");
  expect(waitingText([])).toBe("");
  expect(waitingText(null)).toBe("");
});

test("who uses a key", () => {
  const [ada, bob] = [{ id: "1", name: "Ada" }, { id: "2", name: "Bob" }];
  expect(usersText({ users: [bob, ada] }, "1")).toBe("You and Bob");
  expect(usersText({ users: [ada, bob] })).toBe("Ada and Bob");
  expect(usersText({ users: [] })).toBe("");
  expect(usersText({})).toBe("");
  // somebody who does not see people reads how many there are
  expect(usersText({ users: [ada], other_users: 2 }, "1")).toBe("You and 2 others");
  expect(usersText({ users: [], other_users: 1 }, "1")).toBe("1 person");
});

test("the people of a key are the ones of the answer, and the rest of the list stays", () => {
  const ada = { id: "a", name: "Ada" };
  const bob = { id: "b", name: "Bob" };
  const list = { consumers: [{ name: "bot", note: "Shop", users: [ada, bob] }, { name: "laptop", users: [bob] }], gateway_key: "1" } as unknown as KeyList;
  expect(withUsers(list, { name: "bot", users: [ada] })).toEqual({ ...list, consumers: [{ ...list.consumers[0]!, users: [ada] }, list.consumers[1]!] });
  expect(withUsers(undefined, { name: "bot", users: [ada] })).toBeUndefined();
});
