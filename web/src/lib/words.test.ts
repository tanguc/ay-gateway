import { expect, test } from "bun:test";
import { session } from "@/api/session";
import { deed } from "@/pages/history/words";
import { isNameless, keyCode, keyName, rememberKeys, shortKeyName } from "./words";

test("the endings of keys are gone after a sign-out", () => {
  session.set({ state: "in", version: "1", idle_minutes: 30 });
  rememberKeys({ unnamed_list: [{ fingerprint: "ab12cd34", last4: "9f3k" }] });
  expect(keyName("unnamed:ab12cd34")).toBe("No name …9f3k");
  session.set({ state: "out", ended: false });
  expect(keyName("unnamed:ab12cd34")).toBe("No name ab12cd34");
});

test("a note is the name of a key without one, and its end stays next to it", () => {
  session.set({ state: "in", version: "1", idle_minutes: 30 });
  rememberKeys({ unnamed_list: [{ fingerprint: "ab12cd34", last4: "d9a9", note: "Shop bot" }, { fingerprint: "00ff00ff", note: "  " }] });
  expect(keyName("unnamed:ab12cd34")).toBe("Shop bot …d9a9");
  expect([shortKeyName("unnamed:ab12cd34"), keyCode("unnamed:ab12cd34")]).toEqual(["Shop bot", "…d9a9"]);
  // a short key has no end to show, one that is gone can't get a name
  expect(keyName("unnamed:00ff00ff")).toBe("No name 00ff00ff");
  expect(["unnamed:ab12cd34", "unnamed:00ff00ff", "unnamed:99999999", "bot"].map(isNameless)).toEqual([false, true, false, false]);
  expect(keyCode("bot")).toBe("");
  // the history says it too
  const line = { method: "PUT", route: "/v8/management/unnamed-keys/:fingerprint/note", target: "unnamed:ab12cd34" };
  expect(deed(line).text).toBe("changed what the key Shop bot …d9a9 is called");
  expect(deed({ ...line, target: "unnamed:99999999" }).text).toBe("changed what the key 99999999 is called");
});
