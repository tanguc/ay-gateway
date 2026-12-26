import { api, part } from "@/api/client";
import { say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { useConfirmed } from "@/confirm";
import { toast } from "@/lib/toast";

/** Takes the last change of who answers for a key back, for the keys that follow it too. typed is its name, for one made elsewhere */
export function useUndo() {
  const readAgain = useReadAgain();
  const confirmed = useConfirmed({ title: "Undo the last change", button: "Undo" });
  const run = async (name: string, typed?: string) => {
    if (confirmed.busy) return false;
    try {
      if (!(await confirmed.run(() => api.post(`/consumers/${part(name)}/undo`, typed ? { confirm_name: typed } : undefined)))) return false;
      toast("The last change is undone");
      return true;
    } catch (e) {
      toast({ text: say(e), tone: "warn" });
      return false;
    } finally {
      void readAgain("keys", "accounts", "models", "audit");
    }
  };
  return { run, busy: confirmed.busy };
}
