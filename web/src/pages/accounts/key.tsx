import { useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { api } from "@/api/client";
import { useComputers } from "@/api/computers";
import { useReadAgain } from "@/api/gateway";
import { commandOf, type KeyList, useKeys } from "@/api/keys";
import { useCan, useMe } from "@/api/session";
import { Button } from "@/components/ui/button";
import { Checkbox, RadioCards } from "@/components/ui/choice";
import { Command } from "@/components/ui/command";
import { Dialog, DialogBody, DialogFoot } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { SkeletonRows } from "@/components/ui/skeleton";
import { Failed, useSlow } from "@/components/ui/states";
import { useConfirmed } from "@/confirm";
import { toast } from "@/lib/toast";
import { badName } from "../keys/logic";
import { useUsers } from "../keys/users";
import { Problem } from "./form";
import { freeName, keyNameFor, type Left, leftAfter, type Try } from "./newkey";

const nameRule = "Use lower-case letters, digits, dashes and underscores. Start with a letter or a digit.";
const typed = (text: string) => text.toLowerCase().replace(/\s+/g, "-");

export type NewKey = ReturnType<typeof useNewKey>;

/** The key that comes with a new account: ticked, and named after it until somebody types another name */
export function useNewKey(provider: string, account: string) {
  const may = useCan()("keys", "change");
  const keys = useKeys(may);
  const [on, setOn] = useState(true);
  const [own, setOwn] = useState<string | null>(null);
  const [wrong, setWrong] = useState("");
  const taken = (keys.data?.consumers ?? []).map((one) => one.name);
  const name = own ?? freeName(keyNameFor(provider, account), taken);
  return {
    may,
    on: may && on,
    name,
    wrong,
    turn: setOn,
    type: (text: string) => {
      setOwn(typed(text));
      setWrong("");
    },
    /** Looks at the name before anything is saved */
    ready() {
      if (!may || !on) return true;
      if (badName(name)) return (setWrong(name ? nameRule : "Give the key a name."), false);
      if (!taken.includes(name)) return true;
      const next = freeName(name, taken);
      setOwn(next);
      setWrong(`Another key is called ${name}. ${next} is free.`);
      return false;
    },
  };
}

/** Where the command goes, or how it gets there */
function Gives({ name }: { name: string }) {
  const computers = useComputers();
  return (
    <>
      <p className="[overflow-wrap:anywhere]">
        On your computer: <Command of={name} className="b" />
      </p>
      {computers.data?.length === 0 && (
        <p className="sm sec">
          No computer of yours is connected yet. Type <span className="num">ay connect</span> on one, now or later.
        </p>
      )}
    </>
  );
}

export function KeyTick({ of }: { of: NewKey }) {
  if (!of.may) return null;
  return (
    <Note className="flex-col gap-3">
      <Checkbox checked={of.on} onChange={of.turn}>
        <span className="b">Make a key for it</span>
      </Checkbox>
      {of.on && (
        <>
          <TextField label="Name of the key" value={of.name} onChange={of.type} error={of.wrong} spellCheck={false} autoCapitalize="none" maxLength={63} />
          <Gives name={of.name} />
        </>
      )}
    </Note>
  );
}

/** Makes the key. Answers what is left to do, or null when it is there */
export function useMakeKey() {
  const client = useQueryClient();
  const readAgain = useReadAgain();
  const confirmed = useConfirmed({ title: "Make the key", button: "Make it" });
  const make = async (one: Try, users: string[]): Promise<Left | null> => {
    try {
      const made = await confirmed.run(() => api.post("/consumers", { name: one.name, accounts: [one.account], users }));
      return made ? null : { ...one, why: "You left the box." };
    } catch (e) {
      await readAgain("keys").catch(() => {});
      return leftAfter(e, one, client.getQueryData<KeyList>(["keys"]));
    } finally {
      void readAgain("keys", "accounts", "computers", "audit");
    }
  };
  return { make, busy: confirmed.busy };
}

/** What the toast says at the end */
export const withKey = (account: string, key: string, who = "You") => toast(`${account} is connected. ${who} ${who === "You" ? "get" : "gets"} ${commandOf(key)}.`);

const nobody = "nobody";

/** The account is connected and its key is not made. Says so, and tries again */
export function KeyLeft({ account, left: first, onClose }: { account: string; left: Left; onClose: () => void }) {
  const { make, busy } = useMakeKey();
  const byKey = !useMe()?.person;
  const [left, setLeft] = useState(first);
  const [name, setName] = useState(first.name);
  const [who, setWho] = useState("");
  const [problem, setProblem] = useState("");
  const users = useUsers();
  const slow = useSlow(users.waits);
  const again = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (badName(name)) return setProblem(name ? nameRule : "Give the key a name.");
    if (left.who && !who) return setProblem("Pick a person, or nobody for now.");
    setProblem("");
    // another name can't be there from the try before
    const next = await make({ name, account: left.account, lost: left.lost && name === left.name }, left.who ? (who === nobody ? [] : [who]) : ["me"]);
    if (next) {
      setLeft({ ...next, who: left.who || next.who });
      return setName(next.name);
    }
    onClose();
    const person = users.all.find((one) => one.id === who);
    if (left.who && !person) toast(`${account} is connected, with the key ${name}.`);
    else withKey(account, name, person?.name);
  };
  const leave = () => {
    onClose();
    toast({ text: `${account} is connected. It has no key of its own.` });
  };
  return (
    <Dialog title={`${account} is connected`} width={500} stay onClose={leave}>
      <form onSubmit={again}>
        <DialogBody>
          <Note tone="look" role="alert" title={left.why ? "Its key is not made yet" : "Who uses its key?"}>
            {left.why || (byKey ? "You are signed in with the admin key, and it does not say who you are." : "The gateway can't tell who gets it.")}
          </Note>
          {left.who && (
            <div className="flex flex-col gap-1.5">
              <span className="lb">Who uses it</span>
              {users.query.isError ? (
                <Failed what="The people" error={users.query.error} onRetry={() => void users.query.refetch()} />
              ) : users.waits ? (
                slow && <SkeletonRows rows={2} />
              ) : (
                <RadioCards
                  label="Who uses it"
                  className="max-h-[260px] overflow-y-auto"
                  value={who}
                  onChange={(id) => {
                    setWho(id);
                    setProblem("");
                  }}
                  items={[...users.all.map((one) => ({ value: one.id, label: one.name })), { value: nobody, label: "Nobody for now", note: "You can add people on the page of the key" }]}
                />
              )}
            </div>
          )}
          <TextField
            label="Name of the key"
            value={name}
            onChange={(text) => {
              setName(typed(text));
              setProblem("");
            }}
            hint={
              <>
                The command is <Command of={name} />.
              </>
            }
            spellCheck={false}
            autoCapitalize="none"
            maxLength={63}
          />
          <Problem>{problem}</Problem>
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={leave}>
            Go on without a key
          </Button>
          <Button variant="primary" type="submit" busy={busy}>
            {left.why ? "Try again" : "Make the key"}
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}
