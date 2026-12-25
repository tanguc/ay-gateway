import { expect, test } from "bun:test";
import { session } from "@/api/session";
import { askInBox } from "./index";

test("an open box closes unanswered at a sign-out", async () => {
  session.set({ state: "in", version: "1", idle_minutes: 30 });
  const answer = askInBox({ action: "POST /invites", with: "password" }, { title: "Invite Bob?" });
  session.set({ state: "out", ended: false });
  expect(await Promise.race([answer, new Promise((done) => setTimeout(() => done("still open"), 50))])).toBe(false);
});
