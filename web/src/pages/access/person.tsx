import { type FormEvent, type ReactNode, useState } from "react";
import { api, part } from "@/api/client";
import { isCode, say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { session, type SessionInfo, useCan, useMe } from "@/api/session";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogFoot, Sheet } from "@/components/ui/dialog";
import { Note } from "@/components/ui/note";
import { Failed, State, useSlow } from "@/components/ui/states";
import { SkeletonRows } from "@/components/ui/skeleton";
import { Tag } from "@/components/ui/status";
import { ConfirmField, useConfirmed } from "@/confirm";
import { plural, useNow, useTimes } from "@/lib/format";
import { signOut } from "@/lib/sign-out";
import { toast } from "@/lib/toast";
import { list } from "@/lib/words";
import { useHistory } from "../history/data";
import { linesOf } from "../history/words";
import { ComputersOf, MyComputers } from "./computers";
import { useOwnPerson, usePeople, usePerson, useReachables, useRoles } from "./data";
import type { Sent } from "./link";
import { a, canLimit, type Invite, lastSeen, type Link, manager, nameIn, onlyOwner, roleNote, type Role, type Someone, unnamedOf } from "./model";
import { PasswordDialog } from "./password";
import { noPicking, PickAccounts, PickRole, Problem } from "./parts";

type Step = { on: "sheet" | "password" | "reset" | "remove" } | { on: "role"; to: Role };

type Props = {
  /** "me", or the id of someone */
  id: string;
  onClose: () => void;
  onSent: (sent: Sent) => void;
  onRemoved: (name: string, keys: string[]) => void;
};

/** One person: the sheet, and the boxes that open from it */
export function PersonPanel({ id, onClose, onSent, onRemoved }: Props) {
  const can = useCan();
  const me = useMe()?.person;
  const mine = id === "me" || id === me?.id;
  const people = usePeople(can("people"));
  const own = useOwnPerson(mine);
  const query = mine ? own : people;
  const person = mine ? own.data : people.data?.people.find((one) => one.id === id);
  const [step, setStep] = useState<Step>({ on: "sheet" });
  const slow = useSlow(query.isPending && !person);
  const back = () => setStep({ on: "sheet" });

  if (!person) {
    if (query.isPending && !slow && query.fetchStatus !== "idle") return null;
    let body: ReactNode = <SkeletonRows />;
    if (query.isError) body = <Failed what="This person" error={query.error} onRetry={() => void query.refetch()} />;
    else if (!query.isPending || query.fetchStatus === "idle") {
      body = (
        <State icon="person" title={mine ? "You are signed in with the admin key" : "This person is gone"}>
          {mine ? "It belongs to nobody, so there is no password or device to show." : "Someone may have removed them."}
        </State>
      );
    }
    return (
      <Sheet title={mine ? "You" : "Person"} width={480} onClose={onClose}>
        <DialogBody className="grow">{body}</DialogBody>
        <DialogFoot>
          <Button onClick={onClose}>Done</Button>
        </DialogFoot>
      </Sheet>
    );
  }
  if (step.on === "password") return <PasswordDialog onClose={back} />;
  if (step.on === "reset") return <ResetDialog person={person} onClose={back} onSent={onSent} />;
  if (step.on === "remove") return <RemoveDialog person={person} onClose={back} onRemoved={onRemoved} />;
  if (step.on === "role") return <RoleDialog person={person} to={step.to} mine={mine} onClose={back} />;
  // an open link for a new password. The list has it by the name of the person
  const link = people.data?.invites.find((one) => one.kind === "password" && one.name === person.name);
  return <PersonSheet person={person} mine={mine} everybody={people.data?.people} link={link} onClose={onClose} onStep={setStep} />;
}

type SheetProps = { person: Someone; mine: boolean; everybody?: Someone[]; link?: Invite; onClose: () => void; onStep: (step: Step) => void };

function PersonSheet({ person, mine, everybody, link, onClose, onStep }: SheetProps) {
  const can = useCan();
  const times = useTimes();
  const now = useNow();
  const accounts = useReachables();
  const roles = useRoles(can("people"));
  const readAgain = useReadAgain();
  const confirmed = useConfirmed({ title: `Sign ${mine ? "you" : person.name} out?`, button: "Sign out" });
  const switched = useConfirmed({ title: `Let ${person.name} in again?`, button: "Switch on" });
  const off = useConfirmed({ title: `Switch off ${person.name}?`, button: "Switch off" });
  const taken = useConfirmed({ title: `Take back the link of ${person.name}?`, button: "Take it back" });
  const change = can("people", "change");
  const last = !!everybody && onlyOwner(person, everybody);
  const role = roles.data?.roles.find((one) => one.id === person.role);
  const shown: Role[] = roles.data?.roles ?? [{ id: person.role, name: person.role_name, rights: {}, built_in: true }];
  const seen = lastSeen(person);

  const fail = (e: unknown) => {
    toast({ text: say(e), tone: "warn" });
    void readAgain("people", "me");
  };
  const endOne = async (request: () => Promise<unknown>, done: string) => {
    if (confirmed.busy) return;
    try {
      if (!(await confirmed.run(request))) return;
      toast(done);
      void readAgain("people", "me", "history");
    } catch (e) {
      fail(e);
    }
  };
  const letIn = async () => {
    try {
      if (!(await switched.run(() => api.patch(`/people/${part(person.id)}`, { off: false })))) return;
      toast(`${person.name} can sign in again`);
      void readAgain("people", "history");
    } catch (e) {
      fail(e);
    }
  };

  const keepOut = async () => {
    if (off.busy) return;
    try {
      if (!(await off.run(() => api.patch(`/people/${part(person.id)}`, { off: true })))) return;
      toast(`${person.name} is switched off`);
      void readAgain("people", "history");
    } catch (e) {
      fail(e);
    }
  };
  const takeBack = async () => {
    if (!link || taken.busy) return;
    try {
      if (!(await taken.run(() => api.post(`/invites/${part(link.id)}/cancel`)))) return;
      toast("The link does not work any more");
      void readAgain("people", "history");
    } catch (e) {
      fail(e);
    }
  };

  return (
    <Sheet title={person.name} sub={`${person.role_name}, ${seen ? `last seen ${times.ago(seen, now)}` : "not signed in now"}`} width={480} onClose={onClose}>
      <DialogBody className="grow">
        {person.state === "off" && (
          <Note
            tone="paused"
            title={`${person.name} is switched off`}
            action={
              change && (
                <Button small busy={switched.busy} onClick={letIn}>
                  Switch on
                </Button>
              )
            }
          >
            No sign-in works until this changes.
          </Note>
        )}
        <div className="fld">
          <span className="lb">Role</span>
          {roles.isError ? (
            <Failed what="The roles" error={roles.error} onRetry={() => void roles.refetch()} />
          ) : (
            <PickRole
              roles={shown.some((one) => one.id === person.role) ? shown : [...shown, { id: person.role, name: person.role_name, rights: {}, built_in: false }]}
              value={person.role}
              locked={(one) => one.id !== person.role && (last || !change)}
              onChange={(id) => id !== person.role && onStep({ on: "role", to: shown.find((one) => one.id === id)! })}
            />
          )}
        </div>
        {(person.accounts || (role && canLimit(role))) && (
          <div className="fld">
            <span className="lb">{mine ? "Accounts you may give out" : "Accounts this person may give out"}</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {unnamedOf(person) ? <Tag>{plural(unnamedOf(person), "account")}</Tag> : (person.accounts?.map((id) => <Tag key={id}>{nameIn(accounts.all, id)}</Tag>) ?? <Tag>All accounts</Tag>)}
              {change && role && accounts.may && (
                <Button small variant="ghost" onClick={() => onStep({ on: "role", to: role })}>
                  Change
                </Button>
              )}
            </div>
          </div>
        )}
        <div className="fld">
          <span className="lb">Password</span>
          <Note className="items-center">
            <span className="min-w-0 grow">
              <span className="b block [overflow-wrap:anywhere]">User name {person.name}</span>
              <span className="sm sec">{person.has_password ? `Password set on ${times.date(person.password_set, now)}` : "No password yet"}</span>
            </span>
            {mine ? (
              <Button small onClick={() => onStep({ on: "password" })}>
                Change
              </Button>
            ) : (
              change &&
              person.state === "active" && (
                <Button small onClick={() => onStep({ on: "reset" })}>
                  Send a new link
                </Button>
              )
            )}
          </Note>
          {link && Date.parse(link.expires) > now.getTime() && (
            <Note className="items-center">
              <span className="sm sec min-w-0 grow">A link for a new password is open until {times.moment(link.expires, now)}.</span>
              {can("people", "remove") && (
                <Button small busy={taken.busy} onClick={takeBack}>
                  Take it back
                </Button>
              )}
            </Note>
          )}
        </div>
        <div className="fld">
          <span className="lb">Signed in on</span>
          <Note className="flex-col gap-0 p-0">
            {person.sessions.length === 0 && <p className="sec px-3.5 py-2.5">No device</p>}
            {person.sessions.map((one, i) => (
              <div key={one.id} className={`flex flex-wrap items-center gap-2 px-3.5 py-2.5 ${i ? "border-t border-border" : ""}`}>
                <div className="min-w-0 flex-[1_1_150px]">
                  <span className="b block [overflow-wrap:anywhere]">{one.device || "Unknown device"}</span>
                  <span className="sm sec">
                    Signed in, {one.this_one ? "this device" : `last seen ${times.ago(one.last_seen, now)}`}
                    {one.address && `, from ${one.address}`}
                  </span>
                </div>
                {(mine || change) && (
                  <Button
                    small
                    aria-label={`Sign out ${one.device}`}
                    onClick={() =>
                      one.this_one
                        ? signOut()
                        : endOne(() => api.post(mine ? `/me/sessions/${part(one.id)}/end` : `/people/${part(person.id)}/sessions/${part(one.id)}/end`), `${one.device || "The device"} is signed out`)
                    }
                  >
                    Sign out
                  </Button>
                )}
              </div>
            ))}
          </Note>
          {(mine ? person.sessions.some((one) => !one.this_one) : change && person.sessions.length > 0) && (
            <div>
              <Button
                small
                busy={confirmed.busy}
                onClick={() => endOne(() => api.post(mine ? "/me/sessions/end" : `/people/${part(person.id)}/sessions/end`), mine ? "Your other devices are signed out" : `${person.name} is signed out everywhere`)}
              >
                {mine ? "Sign out everywhere else" : "Sign out everywhere"}
              </Button>
            </div>
          )}
          <Idle />
        </div>
        {mine ? <MyComputers /> : person.devices && <ComputersOf person={person} computers={person.devices} mayTake={change} />}
        {can("history") && <LastChanges id={person.id} />}
        {last && <Note className="sec">{mine ? "You are the only owner. Make someone else an owner before you change your own role." : `${person.name} is the only owner. Make someone else an owner first.`}</Note>}
      </DialogBody>
      <DialogFoot>
        {!mine && !last && can("people", "remove") && (
          <Button variant="danger" onClick={() => onStep({ on: "remove" })}>
            Remove from back office
          </Button>
        )}
        {!mine && !last && change && person.state === "active" && (
          <Button busy={off.busy} onClick={keepOut}>
            Switch off
          </Button>
        )}
        <span className="grow" />
        <Button onClick={onClose}>Done</Button>
      </DialogFoot>
    </Sheet>
  );
}

function Idle() {
  const me = useMe();
  // the admin key has a shorter time of its own, so it doesn't know that of people
  const days = me?.person && Math.round(me.idle_minutes / 1440);
  return <p className="sm sec">{days ? `A device signs out after ${days} ${days === 1 ? "day" : "days"} without use, 30 days at the latest.` : "A device signs out by itself when it is not used, 30 days at the latest."}</p>;
}

function LastChanges({ id }: { id: string }) {
  const query = useHistory();
  const times = useTimes();
  const now = useNow();
  if (!query.data) return null;
  const lines = linesOf(query.data.entries.filter((one) => one.person_id === id)).slice(0, 5);
  if (!lines.length) return null;
  return (
    <div className="fld">
      <span className="lb">Last changes</span>
      <ol className="sec">
        {lines.map((one) => (
          <li key={one.id} className="flex gap-3 py-1">
            <span className="dim w-16 shrink-0">{times.date(one.time, now)}</span>
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {one.text[0]!.toUpperCase() + one.text.slice(1)}
              {one.bad && `, ${one.bad.toLowerCase()}`}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** A new role, or other accounts for the same one */
function RoleDialog({ person, to, mine, onClose }: { person: Someone; to: Role; mine: boolean; onClose: () => void }) {
  const same = to.id === person.role;
  const readAgain = useReadAgain();
  const [accounts, setAccounts] = useState(person.accounts ?? []);
  const [problem, setProblem] = useState("");
  const route = `/people/${part(person.id)}`;
  const confirmed = useConfirmed({ action: `PATCH ${route}` });
  const limit = canLimit(to);
  const { bold, text } = roleNote(person.name, to);
  // a role that does not see accounts can't name any: the list this person has would go with the request
  const { may } = useReachables();
  const closed = limit && !may && (to.id === manager || accounts.length > 0);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (confirmed.busy) return;
    if (closed) return setProblem(noPicking);
    if (to.id === manager && !accounts.length) return setProblem("Pick at least one account this person may give out.");
    setProblem("");
    try {
      const done = await confirmed.run(() => api.patch(route, { role: to.id, accounts: limit && accounts.length ? accounts : null }));
      if (!done) return;
      // what this page shows follows the new rights
      if (mine) {
        const fresh = await api.get<SessionInfo>("/session").catch(() => null);
        if (fresh) session.set({ state: "in", ...fresh });
      }
      onClose();
      toast(same ? `The accounts of ${person.name} are saved` : `${person.name} is now ${a(to.name)}`);
      void readAgain("people", "me", "history");
    } catch (e) {
      setProblem(say(e, { last_owner: "This is the only owner. Make someone else an owner first.", beyond_rights: "You can't give or take rights you don't have yourself.", nothing_changed: "Nothing is changed yet." }));
    }
  };

  return (
    <Dialog title={same ? `Accounts ${person.name} may give out` : `Make ${person.name} ${a(to.name)}?`} onClose={onClose}>
      <form onSubmit={submit}>
        <DialogBody>
          {!same && (
            <Note tone="out" title={bold}>
              {text}
            </Note>
          )}
          {limit && <PickAccounts label={to.id === manager ? "Accounts this person may give out" : "Only for these accounts, or for all when none is picked"} value={accounts} onChange={setAccounts} />}
          {same && <p className="sm sec">Keys that exist already stay as they are.</p>}
          <ConfirmField c={confirmed} note="Asked every time you change people or roles." autoFocus={!limit} />
          <Problem>{problem}</Problem>
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" busy={confirmed.busy} disabled={closed}>
            {same ? "Save" : "Change the role"}
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}

function ResetDialog({ person, onClose, onSent }: { person: Someone; onClose: () => void; onSent: (sent: Sent) => void }) {
  const readAgain = useReadAgain();
  const route = `/people/${part(person.id)}/link`;
  const confirmed = useConfirmed({ action: `POST ${route}` });
  const [problem, setProblem] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (confirmed.busy) return;
    setProblem("");
    try {
      const made = await confirmed.run(() => api.post<Link>(route, { hours: 24 }));
      if (!made) return;
      onSent({ ...made, name: person.name, kind: "password" });
      void readAgain("people", "history");
    } catch (e) {
      setProblem(say(e, { beyond_rights: `${person.name} has rights you don't have, so you can't make this link.`, wrong_place: "The gateway has no address for this link. Look at Settings, Gateway." }));
    }
  };
  return (
    <Dialog title={`A new password for ${person.name}?`} onClose={onClose}>
      <form onSubmit={submit}>
        <DialogBody>
          <p>
            You get a link to send. Whoever opens it can sign in as {person.name}, so send it only to {person.name}.
            {!!person.devices?.length && ` The computers of ${person.name} have to connect again after that.`}
          </p>
          <ConfirmField c={confirmed} note="Asked every time you change people." autoFocus />
          <Problem>{problem}</Problem>
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" busy={confirmed.busy}>
            Make the link
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}

function RemoveDialog({ person, onClose, onRemoved }: { person: Someone; onClose: () => void; onRemoved: Props["onRemoved"] }) {
  const can = useCan();
  const readAgain = useReadAgain();
  const whole = usePerson(person.id);
  const route = `/people/${part(person.id)}/remove`;
  const confirmed = useConfirmed({ action: `POST ${route}` });
  const [problem, setProblem] = useState("");
  const namesOf = (one?: Pick<Someone, "client_keys">) => [...new Set(one?.client_keys?.map((key) => key.consumer))];
  const keys = namesOf(whole.data);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (confirmed.busy) return;
    setProblem("");
    try {
      const done = await confirmed.run(() => api.post<Pick<Someone, "client_keys">>(route, { confirm_name: person.name }));
      if (!done) return;
      const left = done.client_keys ? namesOf(done) : keys;
      onRemoved(person.name, can("keys", "remove") ? left : []);
      void readAgain("people", "history");
    } catch (e) {
      if (isCode(e, "not_found")) void readAgain("people");
      setProblem(say(e, { last_owner: "This is the only owner. Make someone else an owner first.", beyond_rights: `${person.name} has rights you don't have, so you can't remove this person.` }));
    }
  };

  return (
    <Dialog title={`Remove ${person.name}?`} onClose={onClose}>
      <form onSubmit={submit}>
        <DialogBody>
          <Note tone="out" title={`${person.name} can't open the back office any more.`}>
            Open sessions end at once.
            {whole.data?.client_keys &&
              (keys.length
                ? ` ${list(keys)} ${keys.length === 1 ? "keeps" : "keep"} working.${can("keys", "remove") ? ` You can revoke ${keys.length === 1 ? "it" : "them"} next.` : ""}`
                : ` No key belongs to ${person.name}.`)}
          </Note>
          <ConfirmField c={confirmed} note="Asked every time you change people." autoFocus />
          <Problem>{problem}</Problem>
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="remove" type="submit" busy={confirmed.busy}>
            Remove
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}
