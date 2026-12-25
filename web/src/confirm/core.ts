import { api } from "@/api/client";
import { ApiError } from "@/api/errors";
import { span } from "@/lib/format";

export type With = "password" | "admin_key";
export type Need = { action: string; with: With };

export function needOf(e: unknown): Need | null {
  if (!(e instanceof ApiError) || e.code !== "confirm_needed") return null;
  return { action: String(e.data.action ?? ""), with: e.data.with === "admin_key" ? "admin_key" : "password" };
}

/** Tells the gateway who is there. Good for one request to that action, for two minutes */
export function confirm(need: Need, secret: string) {
  return api.post("/confirm", { action: need.action, [need.with]: secret });
}

/**
 * Sends a request, and when the gateway wants a confirmation first, asks and
 * sends it again. undefined means the person left the box.
 */
export async function runConfirmed<T>(request: () => Promise<T>, ask: (need: Need) => Promise<boolean>): Promise<T | undefined> {
  for (let asked = false; ; asked = true) {
    try {
      return await request();
    } catch (e) {
      const need = needOf(e);
      // asked twice for the same thing would go on forever
      if (!need || asked) throw e;
      if (!(await ask(need))) return undefined;
    }
  }
}

/** What the box says after a refusal */
export function whyNot(e: unknown, by: With): string {
  const code = e instanceof ApiError ? e.code : "";
  if (code === "wrong_password") return "That is not your password. After 5 wrong tries, this device waits 30 minutes.";
  if (code === "wrong_key") return "That is not the admin key. After 5 wrong tries, admin access from this machine stops for 30 minutes.";
  if (code === "locked") {
    const wait = e instanceof ApiError && e.retryAfter ? span(e.retryAfter) : "30 minutes";
    return by === "password" ? `Too many wrong passwords. This device waits ${wait}.` : `Too many wrong admin keys. Admin access from this machine waits ${wait}.`;
  }
  return e instanceof ApiError ? e.message : "Something on this page went wrong. Try again.";
}

export const missing = (by: With) => (by === "password" ? "Type your password." : "Type the admin key.");
