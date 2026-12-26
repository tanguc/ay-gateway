import { useState } from "react";
import { api, part } from "@/api/client";
import { isCode, say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { useMe } from "@/api/session";
import { Button, TextButton, TextLink } from "@/components/ui/button";
import { RadioCards, Segmented } from "@/components/ui/choice";
import { Dialog, DialogBody, DialogFoot } from "@/components/ui/dialog";
import { Note } from "@/components/ui/note";
import { ConfirmField, useConfirmed } from "@/confirm";
import { confirm, missing, whyNot } from "@/confirm/core";
import { plural, useTimes } from "@/lib/format";
import { toast } from "@/lib/toast";
import { list as listed } from "@/lib/words";
import { forEach } from "./access";
import { type Expiry, ExpiryField, expiryRule, Problem, TypeName } from "./fields";
import { appOf, endsIn, type Row } from "./logic";
import { KeySecret } from "./secret";
import { followersOf } from "./turns";

const graces = { "0": "Now", "60": "1 hour", "1440": "1 day", "10080": "7 days", "43200": "30 days" };
type Grace = keyof typeof graces;

/** A new key for the same name. Stays drawn until the new key is saved */
export function RenewDialog({ row, atOnce, onName, onClose }: { row: Row; /** starts with the old key ending now: somebody who has it should not */ atOnce?: boolean; onName: () => void; onClose: () => void }) {
  const me = useMe();
  const owner = !me?.person || me.person.owner;
  const own = row.own;
  const [told, setTold] = useState(!own);
  const readAgain = useReadAgain();
  const confirmed = useConfirmed({ action: `POST /consumers/${row.name}/key` });
  const rules = useConfirmed();
  const [grace, setGrace] = useState<Grace>(atOnce ? "0" : "10080");
  // a key of a template keeps its end unless someone picks another one
  const [expiry, setExpiry] = useState<Expiry>(row.key?.template ? (row.key.rules?.expires_at ? "keep" : "never") : endsIn(row.key, new Date()) === null ? "never" : "90");
  const [typed, setTyped] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [refused, setRefused] = useState(false);
  const [made, setMade] = useState<{ secret: string; why: string } | null>(null);

  if (refused) return <Refused title={`You can't renew ${row.name}`} onClose={onClose} />;
  if (own && !owner) {
    return (
      <Dialog title="Only an owner can renew this key" onClose={onClose}>
        <DialogBody>
          <p>This is the gateway's own key. Ask an owner to renew it.</p>
        </DialogBody>
        <DialogFoot>
          <Button onClick={onClose}>Close</Button>
        </DialogFoot>
      </Dialog>
    );
  }
  if (!told) {
    return (
      <Dialog title="Renew the gateway's own key?" width={520} onClose={onClose}>
        <DialogBody>
          <Note tone="out" title="Every program with the old key stops when it ends.">
            ay and other programs on your machines use this key. Give them the new key before the old one ends.
          </Note>
          <ol className="sec flex flex-col gap-1.5">
            {row.kind !== "named" && <li>First, choose its accounts and give it a fixed name. The end of the old key needs both.</li>}
            <li>1. Make the new key here. The old one keeps working for the time you choose.</li>
            <li>2. On each machine, put it into ay and the other programs that have the old one.</li>
            <li>3. Come back and check that the old key is not used any more.</li>
          </ol>
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => (row.kind === "named" ? setTold(true) : onName())}>
            {row.kind === "named" ? "Go on" : "Choose its accounts"}
          </Button>
        </DialogFoot>
      </Dialog>
    );
  }

  const typing = own || row.key?.protected;
  const setEnd = () => rules.run(() => api.patch(`/consumers/${part(row.name)}/rules`, { ...expiryRule(expiry), ...(typing && { confirm_name: row.name }) }));
  const make = async () => {
    setTried(true);
    if (busy || (typing && typed !== row.name)) return;
    setBusy(true);
    setProblem("");
    try {
      const answer = await confirmed.run(() => api.post<{ key: string }>(`/consumers/${part(row.name)}/key`, { overlap_minutes: Number(grace), ...(typing && { confirm_name: typed }) }));
      if (!answer) return;
      let why = "";
      const same = expiry === "keep" || (expiry === "never" && !row.key?.rules?.expires_at);
      if (!own && !same) {
        try {
          if (!(await setEnd())) why = "You left the box.";
        } catch (e) {
          why = say(e);
        }
      }
      setMade({ secret: answer.key, why });
      void readAgain("keys", "audit");
    } catch (e) {
      if (isCode(e, "sees_all_usage")) return setRefused(true);
      setProblem(
        say(e, {
          overlap_running: "The last renewal is still running: an old key works until its end. End it on this page first.",
          owner_only: "Only an owner can renew the gateway's own key.",
          overlap_needed: "The gateway's own key can't stop at once: its programs need time to get the new one. Let the old key work for a while.",
        }),
      );
    } finally {
      setBusy(false);
    }
  };

  if (made) {
    const app = appOf(row);
    const old = grace === "0" ? "The old key stopped just now." : `The old key ${row.shown} works for ${graces[grace]} more. You can end it earlier on this page.`;
    return (
      <KeySecret
        title={`New key for ${row.name}`}
        name={row.name}
        app={app.known ? app.name : "my app"}
        secret={made.secret}
        below={old}
        onClose={onClose}
        problem={
          made.why && (
            <Note
              tone="out"
              role="alert"
              title="The new key is made, but its end date is not set"
              action={
                <Button
                  small
                  busy={rules.busy}
                  onClick={async () => {
                    try {
                      if (await setEnd()) {
                        setMade({ ...made, why: "" });
                        void readAgain("keys");
                      }
                    } catch (e) {
                      setMade({ ...made, why: say(e) });
                    }
                  }}
                >
                  Set it now
                </Button>
              }
            >
              {made.why} The end date from before still counts.
            </Note>
          )
        }
      />
    );
  }

  const part24 = { "0": 0, "60": 6, "1440": 16, "10080": 42, "43200": 62 }[grace];
  return (
    <Dialog title={`Renew ${row.name}`} width={520} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void make();
        }}
      >
        <DialogBody>
          <p className="sec">You get a new key with the same accounts, models and limits. Change it in the app while the old one still works.{(row.key?.users?.length || row.key?.other_users) && " The computers of those who use it get it by themselves."}</p>
          <div className="fld">
            <span className="lb">Old key keeps working for</span>
            <Segmented label="Old key keeps working for" className="bg-background" value={grace} onChange={setGrace} items={(["0", "60", "1440", "10080", "43200"] as const).filter((g) => !own || g !== "0").map((value) => ({ value, label: graces[value] }))} />
          </div>
          <div className="grid grid-cols-[62px_minmax(0,1fr)] items-center gap-x-3 gap-y-2" role="img" aria-label={grace === "0" ? "The old key stops now, the new key works from now on" : `The old key works for ${graces[grace]} more, the new key from now on`}>
            <span className="sm sec">Old key</span>
            <span className="block h-3.5 rounded-[3px] bg-background">
              <span className="block h-3.5 rounded-[3px] bg-muted-foreground" style={{ width: `${24 + part24}%` }} />
            </span>
            <span className="sm sec">New key</span>
            <span className="block h-3.5 rounded-[3px] bg-background">
              <span className="ml-[24%] block h-3.5 rounded-[3px] bg-primary" />
            </span>
            <span />
            <span className="sm dim flex">
              <span className="w-[24%]">Before</span>
              <span className="grow">Now</span>
              {!own && <span>{expiry === "never" ? "No end" : "Expiry"}</span>}
            </span>
          </div>
          {!own && <ExpiryField label="New key expires" value={expiry} onChange={setExpiry} now={row.key?.template ? row.key.rules?.expires_at : undefined} />}
          {typing && <TypeName word={row.name} value={typed} onChange={setTyped} error={tried && typed !== row.name ? `Type ${row.name}.` : undefined} />}
          <ConfirmField c={confirmed} note="Asked every time you replace a key." />
          <Problem text={problem} />
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" busy={busy}>
            Make the new key
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}

function Refused({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <Dialog title={title} onClose={onClose}>
      <DialogBody>
        <Note tone="out" title="This key sees all usage, so only an owner renews it.">
          A new key would show the numbers, limits and credit of everyone. Ask an owner to renew it, or to let it see only its own usage first.
        </Note>
      </DialogBody>
      <DialogFoot>
        <Button onClick={onClose}>Close</Button>
      </DialogFoot>
    </Dialog>
  );
}

export function PauseDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const { set, busy, problem, typed, setTyped, tried } = usePause(row);
  return (
    <Dialog title={`Pause ${row.name}?`} onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (await set(true)) onClose();
        }}
      >
        <DialogBody>
          <p>Its requests are refused from now on. Accounts, limits and history stay, and you can start it again at any time.</p>
          {row.key?.protected && <TypeName word={row.name} value={typed} onChange={setTyped} error={tried && typed !== row.name ? `Type ${row.name}.` : undefined} />}
          <Problem text={problem} />
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" busy={busy}>
            Pause it
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}

/** Pause and start again. Pausing shows Undo */
export function usePause(row: Row) {
  const confirmed = useConfirmed();
  const readAgain = useReadAgain();
  const [problem, setProblem] = useState("");
  const [typed, setTyped] = useState("");
  const [tried, setTried] = useState(false);
  const send = async (paused: boolean, name?: string) => {
    const done = await confirmed.run(() => api.patch(`/consumers/${part(row.name)}/rules`, { paused: paused || null, ...(name && { confirm_name: name }) }));
    if (done) await readAgain("keys", "audit");
    return !!done;
  };
  const set = async (paused: boolean) => {
    setTried(true);
    if (confirmed.busy || (paused && row.key?.protected && typed !== row.name)) return false;
    setProblem("");
    try {
      const name = row.key?.protected ? row.name : undefined;
      if (!(await send(paused, name))) return false;
      const undo = () => send(!paused, name).then((ok) => ok && toast(`${row.name} ${paused ? "works again" : "is paused"}`)).catch((e) => toast({ text: say(e), tone: "warn" }));
      toast({ text: `${row.name} ${paused ? "is paused" : "works again"}`, undo });
      return true;
    } catch (e) {
      setProblem(say(e));
      if (!paused) toast({ text: say(e), tone: "warn" });
      return false;
    }
  };
  return { set, busy: confirmed.busy, problem, typed, setTyped, tried };
}

type RevokeProps = { rows: Row[]; onPause?: () => void; onClose: () => void; onDone: (left: string[]) => void };

/** Takes one or several keys away for good */
export function RevokeDialog({ rows, onPause, onClose, onDone }: RevokeProps) {
  // the ones that follow go first: a key can't go while another one follows it
  const [left, setLeft] = useState(() => [...rows].sort((a, b) => followersOf(a).length - followersOf(b).length));
  const many = rows.length > 1;
  const behind = [...new Set(rows.flatMap(followersOf))].filter((name) => !rows.some((r) => r.name === name));
  const first = rows[0]!;
  const label = first.kind === "named" ? first.name : `${first.name} ${first.shown}`;
  const word = many ? `revoke ${left.length}` : label;
  const c = useConfirmed({ action: "revoke" });
  const readAgain = useReadAgain();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const revoke = async () => {
    if (busy || typed.trim() !== word) return;
    if (!c.secret) return c.refuse(missing(c.by));
    setBusy(true);
    setProblem("");
    let gone = 0;
    let why = "";
    let wrong = "";
    for (const row of left) {
      const path = row.kind === "named" ? `/consumers/${part(row.name)}/revoke` : `/keys/${part(row.code)}/revoke`;
      try {
        // the gateway asks for each key, the password is typed once
        await confirm({ action: `POST ${decodeURIComponent(path)}`, with: c.by }, c.secret);
      } catch (e) {
        wrong = whyNot(e, c.by);
        break;
      }
      try {
        await api.post(path, row.kind === "named" ? { confirm_name: row.name } : { index: row.index, confirm_name: row.code });
        gone++;
      } catch (e) {
        why = many ? `${row.name}: ${say(e)}` : say(e);
        break;
      }
    }
    c.type("");
    c.refuse(wrong);
    setBusy(false);
    const rest = left.slice(gone);
    if (gone) void readAgain("keys", "accounts", "models", "audit");
    if (many) onDone(rest.map((r) => r.id));
    if (rest.length) {
      setLeft(rest);
      // the words to type have the number in them
      if (gone) setTyped("");
      setProblem(gone ? `${plural(gone, "key is", "keys are")} revoked, ${rest.length} not. ${why}` : why);
      return;
    }
    toast(many ? `${rows.length} keys are revoked` : `${label} is revoked`);
    if (!many) onDone([]);
    onClose();
  };

  const names = left.map((r) => r.name);
  if (behind.length) {
    const kept = rows.filter((r) => followersOf(r).some((name) => behind.includes(name))).map((r) => r.name);
    return (
      <Dialog title={many ? `Revoke ${rows.length} keys?` : `Revoke ${label}?`} onClose={onClose}>
        <DialogBody>
          <Note tone="out" title={`${listed(kept)} can't go yet: ${listed(behind, 4)} ${behind.length === 1 ? "uses" : "use"} the same accounts.`}>
            To keep {behind.length === 1 ? "it" : "them"} working, give {behind.length === 1 ? "it" : "them"} accounts of {behind.length === 1 ? "its" : "their"} own first.
          </Note>
          <ul className="flex max-h-[240px] flex-col gap-1 overflow-y-auto">
            {behind.map((name) => (
              <li key={name}>
                <TextLink to={`/keys/${part(name)}`} className="underline [overflow-wrap:anywhere]">
                  {name}
                </TextLink>
              </li>
            ))}
          </ul>
        </DialogBody>
        <DialogFoot>
          <Button variant="primary" onClick={onClose}>
            Close
          </Button>
        </DialogFoot>
      </Dialog>
    );
  }
  return (
    <Dialog title={many ? `Revoke ${left.length} keys?` : `Revoke ${label}?`} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void revoke();
        }}
      >
        <DialogBody>
          <Note tone="out" title={<span className="[overflow-wrap:anywhere]">{many ? `${names.slice(0, 10).join(", ")}${names.length > 10 ? ` and ${names.length - 10} more` : ""} stop working.` : `${label} stops working.`}</span>}>
            Requests fail at once, on every machine that has the key. This can't be undone. Its usage stays in Usage.
          </Note>
          {onPause && (
            <p className="sm sec">
              Only want to stop it for a while?{" "}
              <TextButton className="underline" onClick={onPause}>
                Pause instead
              </TextButton>
            </p>
          )}
          <TypeName word={word} value={typed} onChange={setTyped} />
          <ConfirmField c={c} note="Asked every time you revoke." />
          <Problem text={problem} />
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={typed.trim() === word ? "remove" : "danger"} type="submit" disabled={typed.trim() !== word} className={typed.trim() !== word ? "opacity-55" : undefined} busy={busy}>
            {many ? "Revoke keys" : "Revoke key"}
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}

export function BulkPause({ rows, onClose, onDone }: { rows: Row[]; onClose: () => void; onDone: (left: string[]) => void }) {
  const [names, setNames] = useState(rows.map((r) => r.name));
  const confirmed = useConfirmed();
  const readAgain = useReadAgain();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const send = (all: string[], paused: boolean) => forEach(all, (name) => confirmed.run(() => api.patch(`/consumers/${part(name)}/rules`, { paused: paused || null })));
  const pause = async () => {
    setBusy(true);
    setProblem("");
    const { left, why } = await send(names, true);
    setBusy(false);
    void readAgain("keys", "audit");
    onDone(left);
    if (left.length) {
      setNames(left);
      return setProblem(`${plural(left.length, "key")} not paused. ${why}`);
    }
    // one that was paused before stays paused
    const undo = rows.filter((r) => r.key?.state !== "paused").map((r) => r.name);
    toast({
      text: `${plural(rows.length, "key is", "keys are")} paused`,
      undo: async () => {
        const back = await send(undo, false);
        void readAgain("keys", "audit");
        toast(back.left.length ? { text: `${plural(back.left.length, "key")} still paused. ${back.why}`, tone: "warn" } : "They work again");
      },
    });
    onClose();
  };
  return (
    <Dialog title={`Pause ${plural(names.length, "key")}?`} onClose={onClose}>
      <DialogBody>
        <p className="[overflow-wrap:anywhere]">
          Requests of {names.slice(0, 10).join(", ")}
          {names.length > 10 && ` and ${names.length - 10} more`} are refused from now on. Accounts, limits and history stay, and you can start them again at any time.
        </p>
        <Problem text={problem} />
      </DialogBody>
      <DialogFoot>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" busy={busy} onClick={pause}>
          Pause them
        </Button>
      </DialogFoot>
    </Dialog>
  );
}

export function SeesDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const confirmed = useConfirmed();
  const readAgain = useReadAgain();
  const [access, setAccess] = useState<"own" | "all">(row.key?.usage_access ?? "own");
  const [problem, setProblem] = useState("");
  const save = async () => {
    setProblem("");
    try {
      if (!(await confirmed.run(() => api.put(`/consumers/${part(row.name)}/usage-access`, { access })))) return;
      void readAgain("keys", "audit");
      toast(access === "all" ? `${row.name} sees all usage now` : `${row.name} sees only its own usage now`);
      onClose();
    } catch (e) {
      setProblem(say(e));
    }
  };
  return (
    <Dialog title={`What may ${row.name} see?`} width={520} onClose={onClose}>
      <DialogBody>
        <p className="sec">An app can ask the gateway for usage numbers with its key.</p>
        <RadioCards
          label="What it sees"
          value={access}
          onChange={setAccess}
          items={[
            { value: "own", label: "Own usage only", note: "Its own requests, tokens and limits. This is the default" },
            { value: "all", label: "All usage", note: "The numbers of every key, person and account. It also sees the limits and credit of every account" },
          ]}
        />
        {access === "all" && (
          <Note tone="out" title="This key then sees everyone.">
            Whoever has it can read the usage of all keys, people and accounts, and the limits and credit of every account. It never sees what people asked, and it sends no request to an account it does not reach.
          </Note>
        )}
        <p className="sm sec">Only an owner can change this. Renewing the key keeps the choice.</p>
        <Problem text={problem} />
      </DialogBody>
      <DialogFoot>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" busy={confirmed.busy} onClick={save}>
          Save
        </Button>
      </DialogFoot>
    </Dialog>
  );
}

/** The old key of a renewal, while both work */
export function OldKey({ row, ends, code, mayChange }: { row: Row; ends: string; code: string; mayChange: boolean }) {
  const times = useTimes();
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState("");
  const confirmed = useConfirmed();
  const readAgain = useReadAgain();
  const typing = row.own || row.key?.protected;
  const end = async () => {
    setProblem("");
    if (typing && typed !== row.name) return setProblem(`Type ${row.name}.`);
    try {
      if (!(await confirmed.run(() => api.post(`/consumers/${part(row.name)}/overlap/end`, typing ? { confirm_name: typed } : {})))) return;
      void readAgain("keys", "audit");
      toast("The old key stopped working");
      setAsking(false);
    } catch (e) {
      setProblem(say(e));
    }
  };
  return (
    <>
      <Note
        onPage
        tone="soon"
        title={
          <>
            The old key <span className="num">{code}</span> still works
          </>
        }
        action={mayChange && <Button small onClick={() => setAsking(true)}>End it now</Button>}
      >
        It ends {times.moment(ends)}. Give the new key to every program before that.
      </Note>
      {asking && (
        <Dialog title="End the old key now?" onClose={() => setAsking(false)}>
          <DialogBody>
            <p>
              Programs that still use <span className="num">{code}</span> are refused at once. The new key goes on working.
            </p>
            {typing && <TypeName word={row.name} value={typed} onChange={setTyped} />}
            <Problem text={problem} />
          </DialogBody>
          <DialogFoot>
            <Button variant="ghost" onClick={() => setAsking(false)}>
              Cancel
            </Button>
            <Button variant="primary" busy={confirmed.busy} onClick={end}>
              End it
            </Button>
          </DialogFoot>
        </Dialog>
      )}
    </>
  );
}
