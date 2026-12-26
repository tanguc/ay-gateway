import { expect, test } from "bun:test";
import { ApiError } from "@/api/errors";
import { runConfirmed, whyNot } from "./core";

const needed = () => new ApiError(403, "confirm_needed", "Confirm this.", { action: "POST /keys", with: "admin_key" });

test("asks, then sends the request again", async () => {
  let sent = 0;
  const asked: unknown[] = [];
  const answer = await runConfirmed(
    async () => {
      if (++sent === 1) throw needed();
      return "done";
    },
    async (need) => (asked.push(need), true),
  );
  expect(answer).toBe("done");
  expect(asked).toEqual([{ action: "POST /keys", with: "admin_key" }]);
});

test("leaving the box sends nothing more", async () => {
  let sent = 0;
  const request = async () => {
    sent++;
    throw needed();
  };
  expect(await runConfirmed(request, async () => false)).toBeUndefined();
  expect(sent).toBe(1);
});

test("asks once, and passes other refusals on", async () => {
  let asked = 0;
  const always = async () => {
    throw needed();
  };
  expect(runConfirmed(always, async () => (asked++, true))).rejects.toThrow();
  await Bun.sleep(1);
  expect(asked).toBe(1);
  const other = async () => {
    throw new ApiError(409, "followed", "Other keys follow it.");
  };
  expect(runConfirmed(other, async () => true)).rejects.toThrow("Other keys follow it.");
});

test("says how long a lock lasts", () => {
  expect(whyNot(new ApiError(403, "wrong_password", ""), "password")).toContain("not your password");
  expect(whyNot(new ApiError(429, "locked", ""), "password")).toContain("30 minutes");
});
