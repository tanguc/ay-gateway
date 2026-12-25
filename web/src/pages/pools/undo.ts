import { useLocation } from "wouter";
import { part } from "@/api/client";
import { say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { useConfirmed } from "@/confirm";
import { toast } from "@/lib/toast";
import { undoPool } from "./api";

/** Takes the last change of a pool back. Its name can change with it */
export function useUndo() {
  const [at, go] = useLocation();
  const readAgain = useReadAgain();
  const confirmed = useConfirmed({ title: "Undo the last change", button: "Undo" });
  return async (name: string) => {
    try {
      const back = await confirmed.run(() => undoPool(name));
      if (!back) return;
      if (back.name !== name && at === `/pools/${part(name)}`) go(`/pools/${part(back.name)}`, { replace: true });
      toast("The last change is undone");
      await readAgain("pools", "accounts", "keys");
    } catch (e) {
      toast({ text: say(e), tone: "warn" });
    }
  };
}
