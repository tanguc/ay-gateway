import { api } from "@/api/client";
import { isCode } from "@/api/errors";
import { end } from "@/api/session";
import { toast } from "./toast";

export async function signOut() {
  try {
    await api.delete("/session");
  } catch (e) {
    // the gateway still has the session, so this page keeps it too
    if (isCode(e, "not_saved")) return toast({ text: "The gateway could not sign you out. You are still signed in.", tone: "warn" });
    // the cookie of a gateway that doesn't answer ends by itself
  }
  end(false);
}
