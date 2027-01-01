import { expect, test } from "bun:test";
import { accountLabel, distinctLabels, finds, providersOf } from "./find";

test("finds every word across the name and provider, in either order", () => {
  expect(finds("  CLAUDE   gmail ", "person@gmail.example", "Claude")).toBe(true);
  expect(finds("gmail codex", "person@gmail.example", "Claude")).toBe(false);
  expect(finds(" ", "person@gmail.example")).toBe(true);
});

test("same-name logins get provider labels and only exact label collisions get numbers", () => {
  const name = "person@example.com";
  const claude = accountLabel(name, "Claude");
  const codex = accountLabel(name, "Codex");
  const labels = distinctLabels(new Map([["codex-b", codex], ["claude", claude], ["codex-a", codex]]));
  expect([...labels]).toEqual([["codex-b", `${codex} (2)`], ["claude", claude], ["codex-a", `${codex} (1)`]]);
  expect(providersOf(["github-copilot", "codex", "copilot", "claude"])).toEqual(["Claude", "Codex", "Copilot"]);
});
