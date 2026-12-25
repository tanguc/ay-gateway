import { type FormEvent, useState } from "react";
import { api, part } from "@/api/client";
import { isCode, say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { useKeys } from "@/api/keys";
import { useCan } from "@/api/session";
import { tokensOf, useStats } from "@/api/usage";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogFoot } from "@/components/ui/dialog";
import { Note } from "@/components/ui/note";
import { ConfirmField, useConfirmed } from "@/confirm";
import { cn } from "@/lib/cn";
import { plural, tokens, useNow, useTimes } from "@/lib/format";
import { toast } from "@/lib/toast";
import { list } from "@/lib/words";
import { Problem } from "./parts";

/** After someone was removed: which of the keys they were shown should stop too */
export function RemovedDialog({ name, keys, onClose }: { name: string; keys: string[]; onClose: () => void }) {
  const can = useCan();
  const times = useTimes();
  const now = useNow();
  const readAgain = useReadAgain();
  const all = useKeys(can("keys"));
  const today = times.dayKey(now);
  const usage = useStats({ group_by: "consumer", consumer: keys, from: today, to: today }, { enabled: can("usage") && times.ready });
  const [left, setLeft] = useState(keys);
  const [on, setOn] = useState<string[]>([]);
  const [problem, setProblem] = useState("");
  const route = (key: string) => `/consumers/${part(key)}/revoke`;
  const confirmed = useConfirmed({ action: on.map((key) => `POST ${route(key)}`) });

  const about = (key: string) => {
    const used = all.data?.consumers.find((one) => one.name === key)?.last_used_at;
    const row = usage.data?.groups.find((one) => one.consumer === key);
    const parts = [usage.data && (row ? `${tokens(tokensOf(row))} tokens today` : "Nothing today"), all.data && (used ? `last used ${times.ago(used, now)}` : "never used")].filter(Boolean).join(", ");
    return parts && parts[0]!.toUpperCase() + parts.slice(1);
  };

  const keep = () => {
    onClose();
    toast(left.length ? `${name} is removed. The keys keep working.` : `${name} is removed`);
  };

  const revoke = async (e: FormEvent) => {
    e.preventDefault();
    if (confirmed.busy || !on.length) return;
    setProblem("");
    const gone: string[] = [];
    const rest = new Set(on);
    try {
      const done = await confirmed.run(async () => {
        for (const key of [...rest]) {
          await api.post(route(key)).catch((e) => {
            if (!isCode(e, "not_found")) throw e;
          });
          rest.delete(key);
          gone.push(key);
        }
        return true;
      });
      if (!done) return;
      onClose();
      toast(`${list(gone)} ${gone.length === 1 ? "is" : "are"} revoked`);
    } catch (e) {
      setProblem(`${gone.length ? `${list(gone)} ${gone.length === 1 ? "is" : "are"} revoked. ` : ""}${[...rest][0]} is not: ${say(e, { protected: "it was made elsewhere. Revoke it in Keys, by its name." })}`);
    } finally {
      if (gone.length) {
        setLeft((old) => old.filter((one) => !gone.includes(one)));
        setOn([...rest]);
        void readAgain("keys", "history");
      }
    }
  };

  return (
    <Dialog title={`${name} is removed`} onClose={keep}>
      <form onSubmit={revoke}>
        <DialogBody>
          <p>
            {plural(left.length, "key")} {name} made here still {left.length === 1 ? "works" : "work"}, because apps may depend on {left.length === 1 ? "it" : "them"}. Do you want to revoke{" "}
            {left.length === 1 ? "it" : "them"}?
          </p>
          <Note className="max-h-[320px] flex-col gap-0 overflow-y-auto p-1.5">
            {left.map((key) => {
              const picked = on.includes(key);
              return (
                <button key={key} type="button" className="pk" role="checkbox" aria-checked={picked} onClick={() => setOn(picked ? on.filter((one) => one !== key) : [...on, key])}>
                  <span className={cn("cb", picked && "bon")}>{picked && <Icon name="check" size={12} width={2.4} />}</span>
                  <span className="min-w-0 flex-1 text-left [overflow-wrap:anywhere]">
                    <span className="b block">{key}</span>
                    <span className="sm sec">{about(key)}</span>
                  </span>
                </button>
              );
            })}
          </Note>
          <p className="sm sec">You can also do this later, in Keys.</p>
          {on.length > 0 && <ConfirmField c={confirmed} note="Asked every time you revoke a key." />}
          <Problem>{problem}</Problem>
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={keep}>
            Keep them all
          </Button>
          {on.length ? (
            <Button variant="remove" type="submit" busy={confirmed.busy}>
              {`Revoke ${plural(on.length, "key")}`}
            </Button>
          ) : (
            <Button variant="danger" disabled>
              Revoke
            </Button>
          )}
        </DialogFoot>
      </form>
    </Dialog>
  );
}
