import { type FormEvent, useState } from "react";
import { api, part } from "@/api/client";
import { say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { commandOf } from "@/api/keys";
import { useCan, useMe } from "@/api/session";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Command } from "@/components/ui/command";
import { Dialog, DialogBody, DialogFoot } from "@/components/ui/dialog";
import { SearchInput } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { SkeletonRows } from "@/components/ui/skeleton";
import { Failed, useSlow } from "@/components/ui/states";
import { ConfirmField, useConfirmed } from "@/confirm";
import { plural } from "@/lib/format";
import { toast } from "@/lib/toast";
import { list as listed } from "@/lib/words";
import { usePeople } from "../access/data";
import { Pick, Problem } from "./fields";
import type { Row } from "./logic";

type User = { id: string; name: string };

/** Who can be given a key: oneself first, and the others for somebody who sees people */
export function useUsers() {
  const me = useMe()?.person;
  const sees = useCan()("people");
  const query = usePeople(sees);
  const others = (query.data?.people ?? []).filter((one) => one.state === "active" && one.id !== me?.id).map(({ id, name }) => ({ id, name }));
  const all: User[] = [...(me ? [{ id: me.id, name: me.name }] : []), ...others];
  return { all, me: me?.id ?? "", query, waits: sees && query.isPending };
}

type PickProps = { value: string[]; onChange: (ids: string[]) => void; users: ReturnType<typeof useUsers>; /** those who use it already */ without?: string[] };

export function PickUsers({ value, onChange, users, without = [] }: PickProps) {
  const [text, setText] = useState("");
  const slow = useSlow(users.waits);
  const open = users.all.filter((one) => !without.includes(one.id));
  const shown = open.filter((one) => one.name.toLowerCase().includes(text.trim().toLowerCase()));
  return (
    <>
      {open.length > 8 && <SearchInput label="Find a person" placeholder="Find by name" value={text} onChange={setText} className="max-w-none! flex-none!" />}
      <div className="note max-h-[260px] flex-col gap-0! overflow-y-auto px-1.5! py-1!">
        {shown.map((one) => (
          <Pick
            key={one.id}
            on={value.includes(one.id)}
            name={one.id === users.me ? "Me" : one.name}
            kind={one.id === users.me ? one.name : ""}
            onPick={() => onChange(value.includes(one.id) ? value.filter((id) => id !== one.id) : [...value, one.id])}
          />
        ))}
        {users.query.isError ? (
          <Failed what="The people" error={users.query.error} onRetry={() => void users.query.refetch()} />
        ) : users.waits ? (
          slow && <SkeletonRows rows={2} />
        ) : (
          !shown.length && <p className="sec px-2 py-2.5">{open.length ? "Nobody has this name." : users.all.length ? "Everybody uses it already." : "Nobody is on this gateway yet. Invite people on the page Access."}</p>
        )}
      </div>
    </>
  );
}

/** In the form of a new key */
export function UsersField({ name, value, onChange }: { name: string; value: string[]; onChange: (ids: string[]) => void }) {
  const users = useUsers();
  return (
    <div className="fld" role="group" aria-label="Who uses it">
      <span className="lb">
        Who uses it <span className="dim font-normal">optional</span>
      </span>
      <PickUsers value={value} onChange={onChange} users={users} />
      <p className="sm sec [overflow-wrap:anywhere]">
        {value.length ? (
          <>
            On their computers: <Command of={name} />
          </>
        ) : (
          "They get a command for it on their computers. Leave it empty for an app or a server."
        )}
      </p>
    </div>
  );
}

type CardProps = { row: Row; mayAdd: boolean; mayTake: boolean; onRenew?: () => void };

/** The people of a key, on its page */
export function WhoUses({ row, mayAdd, mayTake, onRenew }: CardProps) {
  const me = useMe()?.person?.id;
  const [adding, setAdding] = useState(false);
  const [taking, setTaking] = useState<User | null>(null);
  const users = [...(row.key?.users ?? [])].sort((a, b) => Number(b.id === me) - Number(a.id === me) || a.name.localeCompare(b.name));
  const more = row.key?.other_users ?? 0;
  return (
    <Card
      title="Who uses it"
      action={
        mayAdd && (
          <Button small onClick={() => setAdding(true)}>
            Add
          </Button>
        )
      }
    >
      {users.length || more ? (
        <>
          <p className="sec px-card pb-3 [overflow-wrap:anywhere]">
            On their computers: <Command of={row.name} className="b" />
          </p>
          <ul>
            {users.map((one) => (
              <li key={one.id} className="flex items-center gap-3 border-t border-border px-card py-2.5">
                <span className="min-w-0 grow [overflow-wrap:anywhere]">
                  <span className="b">{one.name}</span>
                  {one.id === me && <span className="dim"> you</span>}
                </span>
                {mayTake && (
                  <Button small variant="ghost" aria-label={`Remove ${one.name}`} onClick={() => setTaking(one)}>
                    Remove
                  </Button>
                )}
              </li>
            ))}
            {more > 0 && <li className="sec border-t border-border px-card py-2.5">{users.length ? plural(more, "other") : plural(more, "person", "people")}. Names are for those who see people.</li>}
          </ul>
        </>
      ) : (
        <p className="sec px-card pb-4">Nobody gets a command for it. Whoever has the key can use it.</p>
      )}
      {adding && <AddUsers row={row} onClose={() => setAdding(false)} />}
      {taking && <RemoveUser row={row} user={taking} onRenew={onRenew} onClose={() => setTaking(null)} />}
    </Card>
  );
}

const usersNow = (row: Row) => (row.key?.users ?? []).map((one) => one.id);
const save = (name: string, users: string[]) => api.put(`/consumers/${part(name)}/users`, { users });

function AddUsers({ row, onClose }: { row: Row; onClose: () => void }) {
  const readAgain = useReadAgain();
  const users = useUsers();
  const now = usersNow(row);
  const [picked, setPicked] = useState<string[]>([]);
  const [problem, setProblem] = useState("");
  const confirmed = useConfirmed({ action: `PUT /consumers/${row.name}/users` });
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (confirmed.busy) return;
    if (!picked.length) return setProblem("Pick at least one person.");
    setProblem("");
    try {
      if (!(await confirmed.run(() => save(row.name, [...now, ...picked])))) return;
      void readAgain("keys", "audit", "computers", "people");
      const names = users.all.filter((one) => picked.includes(one.id)).map((one) => (one.id === users.me ? "You" : one.name));
      toast(`${listed(names)} ${names.length === 1 && names[0] !== "You" ? "gets" : "get"} ${commandOf(row.name)}`);
      onClose();
    } catch (e) {
      setProblem(say(e));
      void readAgain("keys");
    }
  };
  return (
    <Dialog title={now.length || row.key?.other_users ? `Who else uses ${row.name}?` : `Who uses ${row.name}?`} onClose={onClose}>
      <form onSubmit={add}>
        <DialogBody>
          <p className="[overflow-wrap:anywhere]">
            Their computers get the key by themselves, and the command <Command of={row.name} className="b" />.
          </p>
          <div className="fld" role="group" aria-label="People">
            <PickUsers
              value={picked}
              onChange={(ids) => {
                setPicked(ids);
                setProblem("");
              }}
              users={users}
              without={now}
            />
          </div>
          <ConfirmField c={confirmed} note="Asked every time somebody gets a key." />
          <Problem text={problem} />
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" busy={confirmed.busy}>
            Add
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}

function RemoveUser({ row, user, onRenew, onClose }: { row: Row; user: User; onRenew?: () => void; onClose: () => void }) {
  const readAgain = useReadAgain();
  const mine = useMe()?.person?.id === user.id;
  const confirmed = useConfirmed({ title: "Remove from this key", button: "Remove" });
  const [problem, setProblem] = useState("");
  const [done, setDone] = useState(false);
  const who = mine ? "You" : user.name;
  const take = async () => {
    if (confirmed.busy) return;
    setProblem("");
    try {
      if (!(await confirmed.run(() => save(row.name, usersNow(row).filter((id) => id !== user.id))))) return;
      void readAgain("keys", "audit", "computers", "people");
      setDone(true);
    } catch (e) {
      setProblem(say(e));
      void readAgain("keys");
    }
  };
  if (done) {
    return (
      <Dialog title={`${who} ${mine ? "don't" : "doesn't"} get ${commandOf(row.name)} any more`} onClose={onClose}>
        <DialogBody>
          <p>The command goes away by itself. A copy of the key goes on working until the key is renewed.</p>
          {onRenew ? <p className="sec">Those who still use it get the new key by themselves.</p> : <p className="sec">Somebody who may renew keys can do that on this page.</p>}
        </DialogBody>
        <DialogFoot>
          <Button variant={onRenew ? "ghost" : "default"} onClick={onClose}>
            Done
          </Button>
          {onRenew && (
            <Button
              variant="primary"
              icon="renew"
              onClick={() => {
                onClose();
                onRenew();
              }}
            >
              Renew key
            </Button>
          )}
        </DialogFoot>
      </Dialog>
    );
  }
  return (
    <Dialog title={mine ? `Stop using ${row.name}?` : `Remove ${user.name} from ${row.name}?`} onClose={onClose}>
      <DialogBody>
        <p className="[overflow-wrap:anywhere]">
          <Command of={row.name} className="b" /> goes from {mine ? "your computers" : `the computers of ${user.name}`}.
        </p>
        <Note tone="look" title="The key itself goes on working.">
          Whoever copied it can use it until the key is renewed.{onRenew && " You can do that next."}
        </Note>
        <Problem text={problem} />
      </DialogBody>
      <DialogFoot>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="remove" busy={confirmed.busy} onClick={take}>
          Remove
        </Button>
      </DialogFoot>
    </Dialog>
  );
}
