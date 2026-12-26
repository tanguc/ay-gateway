import { expect, test } from "bun:test";

const kept = new Map<string, string>();
Object.assign(globalThis, {
  sessionStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) },
});
const { askName, begin, end, knownName, session, token } = await import("./session");

const person = { id: "1", name: "Sam", role: "r", role_name: "R", owner: false, rights: {}, accounts: null, session: "s" };
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

// another script of this address can open the same channel. It must get nothing it can call the gateway with
test("no tab hands its session to a channel", async () => {
  begin({ token: "tab-token-1", version: "1", idle_minutes: 30, person });
  const other = new BroadcastChannel("ay-admin");
  const got: unknown[] = [];
  other.onmessage = (event) => got.push(event.data);
  for (const type of ["ask", "who", "give", "token"]) other.postMessage({ type });
  await wait(60);
  expect(JSON.stringify(got)).not.toContain("tab-token-1");
  expect(got).toEqual([{ type: "name", name: "Sam" }]);

  // and takes none from it
  kept.clear();
  other.postMessage({ type: "give", token: "planted" });
  await wait(30);
  expect(token()).toBe("");
  other.close();
});

test("a new tab knows the name and nothing else", async () => {
  session.set({ state: "starting" });
  end(false); // signed out here: no name stays
  expect(knownName()).toBe("");
  const other = new BroadcastChannel("ay-admin");
  other.onmessage = (event) => {
    if (event.data?.type === "who") other.postMessage({ type: "name", name: "Robin", token: "planted" });
  };
  await askName(100);
  expect(knownName()).toBe("Robin");
  expect(token()).toBe("");
  other.postMessage({ type: "out" });
  await wait(30);
  expect(knownName()).toBe("");
  other.close();
});

// a sign-in of somebody else in a second tab ends the session of the first. What the first then learns must not reach the second
test("a session the gateway ended is told to no other tab, a sign-out is", async () => {
  const other = new BroadcastChannel("ay-admin");
  const got: unknown[] = [];
  other.onmessage = (event) => got.push(event.data);
  begin({ token: "tab-token-2", version: "1", idle_minutes: 30, person });
  end(true);
  await wait(30);
  expect(token()).toBe("");
  expect(session.get()).toEqual({ state: "out", ended: true });
  expect(got).toEqual([]);

  begin({ token: "tab-token-3", version: "1", idle_minutes: 30, person });
  end(false);
  await wait(30);
  expect(got).toEqual([{ type: "out" }]);
  other.close();
});
