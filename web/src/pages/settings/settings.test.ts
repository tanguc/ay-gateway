import { expect, test } from "bun:test";
import { answeredText, changeText, followText, pathName, payerText, pluginText, sizes } from "./model";
import { openText } from "./control";
import { watchStep } from "./watch";

const start = "2026-01-02T10:00:00Z";
const later = "2026-01-02T11:00:00Z";

test("a restart is a silence and another start", () => {
  let step = watchStep({ startedAt: start }, start, 0);
  expect(step.back).toBe(false);
  step = watchStep(step.watch, null, 1000);
  expect(step).toMatchObject({ back: false, watch: { goneAt: 1000 } });
  step = watchStep(step.watch, null, 3000);
  expect(watchStep(step.watch, later, 5000)).toMatchObject({ back: true, seconds: 4 });
});

test("a fast restart falls between two looks", () => {
  const step = watchStep({ startedAt: start }, later, 2000);
  expect(step.back).toBe(true);
  expect(step.seconds).toBeUndefined();
});

test("a lost connection is no restart", () => {
  const gone = watchStep({ startedAt: start }, null, 1000);
  expect(watchStep(gone.watch, start, 2000)).toEqual({ watch: { startedAt: start }, back: false });
});

test("a gateway that doesn't say when it started", () => {
  expect(watchStep({}, "", 0).back).toBe(false);
  expect(watchStep({ goneAt: 0 }, "", 200)).toMatchObject({ back: true, seconds: 1 });
});

test("names for what changes", () => {
  expect(pathName("routing.strategy")).toBe("How accounts take turns");
  expect(pathName("routing.retry.request-retry")).toBe("Trying again");
  expect(pathName("upstream.openai-compatibility[2].models[]")).toBe("Bought keys");
  expect(pathName("plugins.configs.archive.priority")).toBe("The plugin archive");
  expect(pathName("something.else")).toBe("something.else");
  expect(changeText({ path: "a[]", change: "added", count: 2 })).toBe("2 entries come back");
  expect(changeText({ path: "a[]", change: "removed" })).toBe("1 entry goes away");
  expect(changeText({ path: "a", change: "changed" })).toBe("Goes back to what it was");
});

test("open is not the same for apps and for the back office", () => {
  const state = { open: "requests_only", now: "requests_only", restart_needed: false, address: null, missing: [], proxy_here: false, this_device: "gateway" } as const;
  expect(openText({ ...state, missing: [] })).toStartWith("Apps on other devices reach it with a key.");
  expect(openText({ ...state, missing: [], proxy_here: true })).toContain("through the proxy");
  expect(openText({ ...state, missing: [], open: "no" })).toBe("Only the machine itself can reach it, apps too");
});

test("the size in use is always one to pick", () => {
  expect(sizes(75, [10, 50, 200], String).map((one) => one.value)).toEqual(["10", "50", "75", "200"]);
  expect(sizes(0, [10, 50], (n) => (n ? String(n) : "All")).map((one) => one.label)).toEqual(["10", "50", "All"]);
});

test("texts of plugins and payers", () => {
  const plugin = { id: "account-scope", registered: true, enabled: true, effective_enabled: true };
  expect(pluginText({ ...plugin, locked: "required" }, true)).toBe("Keeps keys to their accounts. The gateway does not start without it");
  expect(pluginText({ ...plugin, id: "own", metadata: { version: "1.2" }, effective_enabled: false }, true)).toBe("Version 1.2. It is on, but does not run. The log says why");
  expect(payerText("bot", { pool: "work", accounts: ["one"] })).toBe("bot uses the pool work");
  expect(payerText("bot", { accounts: ["one", "two", "three"] })).toBe("bot uses one, two and three");
  expect(payerText("bot", undefined)).toBe("");
  const kept = { fixed: {}, plugins: [{ ...plugin, id: "archive" }], plugins_enabled: false };
  expect(answeredText(kept)).toContain("never kept");
  expect(answeredText({ ...kept, plugins_enabled: true })).toContain("archive keeps");
  expect(answeredText({ ...kept, fixed: { "observability.logs.request-log": true } })).toContain("request-log is on");
});

test("a switch, a number or a choice says what it is now and what comes back", () => {
  expect(changeText({ path: "routing.strategy", change: "changed", before: "round-robin", after: "fill-first" })).toBe("Goes back to fill-first. It is round-robin now.");
  expect(changeText({ path: "routing.session-affinity", change: "added", after: "true" })).toBe("Comes back as on.");
  expect(changeText({ path: "routing.session-affinity", change: "removed", before: "false" })).toBe("Goes away. It is off now.");
  // anything else could hold a secret, so the gateway sends no value
  expect(changeText({ path: "requests.proxy-url", change: "changed" })).toBe("Goes back to what it was");
});

test("what follows an account to its earlier id is named once", () => {
  const one = { account: "api-keys.claude[]", consumers: ["team-app"], pools: ["work"], templates: [] };
  expect(followText([one])).toBe("client key team-app; pool work");
  expect(followText([one, { account: "api-keys.gemini[]", consumers: ["bot", "team-app"], pools: [], templates: ["editors"] }])).toBe("client keys bot, team-app; pool work; key template editors");
});
