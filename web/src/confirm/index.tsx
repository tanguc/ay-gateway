import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { session, useMe } from "@/api/session";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogFoot } from "@/components/ui/dialog";
import { Note } from "@/components/ui/note";
import { store } from "@/lib/store";
import { confirm, missing, type Need, needOf, runConfirmed, whyNot, type With } from "./core";

type Words = { title?: string; button?: string };
type Asking = Need & Words & { answer: (ok: boolean) => void };

const asking = store<Asking | null>(null);

// an open box asks for the password of the person who was signed in
session.watch(() => {
  if (session.get().state === "out") asking.get()?.answer(false);
});

/** exported for its test */
export function askInBox(need: Need, words: Words) {
  asking.get()?.answer(false);
  return new Promise<boolean>((done) => {
    asking.set({
      ...need,
      ...words,
      answer: (ok) => {
        asking.set(null);
        done(ok);
      },
    });
  });
}

export type Confirmed = ReturnType<typeof useConfirmed>;

/**
 * Every change of the back office goes through run(). It sends the request,
 * and when the gateway wants the password (or the admin key) again, it asks
 * and repeats the request.
 *
 *   const confirmed = useConfirmed();
 *   const done = await confirmed.run(() => api.post(`/invites`, body));
 *   if (!done) return; // left the box, or a wrong password in the field
 *
 * For a dialog of the design that has the password field inside, name the
 * action and put <ConfirmField c={confirmed} /> in it. When one button sends
 * several requests, name all their actions: the password is typed once.
 */
export function useConfirmed({ action = [], ...words }: { action?: string | string[] } & Words = {}) {
  const by: With = useMe()?.person ? "password" : "admin_key";
  const [secret, setSecret] = useState("");
  const [wrong, setWrong] = useState("");
  const [busy, setBusy] = useState(false);
  const inline = useRef(false);
  const now = useRef({ action, by, secret, words });
  now.current = { action, by, secret, words };

  const run = useCallback(async <T,>(request: () => Promise<T>): Promise<T | undefined> => {
    const { by, secret, words } = now.current;
    const actions = [now.current.action].flat().filter(Boolean);
    setBusy(true);
    try {
      if (inline.current && actions.length) {
        if (!secret) {
          setWrong(missing(by));
          return undefined;
        }
        try {
          for (const action of actions) await confirm({ action, with: by }, secret);
        } catch (e) {
          setWrong(whyNot(e, by));
          return undefined;
        } finally {
          setSecret("");
        }
      }
      return await runConfirmed(request, (need) => askInBox(need, words));
    } finally {
      setBusy(false);
    }
  }, []);

  const type = useCallback((text: string) => {
    setSecret(text);
    setWrong("");
  }, []);
  // refuse: for a dialog that confirms several requests itself
  return { run, busy, by, secret, wrong, type, refuse: setWrong, inline };
}

/** The password field inside a dialog. `note` says when it is asked, in the words of the design */
export function ConfirmField({ c, note, autoFocus }: { c: Confirmed; note?: string; autoFocus?: boolean }) {
  const { inline } = c;
  useEffect(() => {
    inline.current = true;
    return () => {
      inline.current = false;
    };
  }, [inline]);
  return (
    <Note className="flex-col gap-2">
      <SecretInput by={c.by} value={c.secret} wrong={c.wrong} onChange={c.type} autoFocus={autoFocus} />
      {note && (
        <p className="sm dim">
          {note}
          {c.by === "admin_key" && " You are signed in with the admin key."}
        </p>
      )}
    </Note>
  );
}

type InputProps = { by: With; value: string; wrong: string; onChange: (text: string) => void; autoFocus?: boolean };

function SecretInput({ by, value, wrong, onChange, autoFocus }: InputProps) {
  const id = useId();
  return (
    <>
      <label className="fld">
        <span className="lb">{by === "password" ? "Your password" : "Admin key"}</span>
        <input
          className="inp num"
          type="password"
          autoComplete={by === "password" ? "current-password" : "off"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={!!wrong}
          aria-describedby={wrong ? id : undefined}
          autoFocus={autoFocus}
        />
      </label>
      {wrong && (
        <p className="sm bad" role="alert" id={id}>
          {wrong}
        </p>
      )}
    </>
  );
}

/** The box for requests without a field of their own. Once, in the shell */
export function ConfirmHost() {
  const now = asking.use();
  return now && <Box key={now.action} now={now} />;
}

function Box({ now }: { now: Asking }) {
  const [secret, setSecret] = useState("");
  const [wrong, setWrong] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!secret) return setWrong(missing(now.with));
    setBusy(true);
    try {
      await confirm(now, secret);
      now.answer(true);
    } catch (e) {
      setWrong(whyNot(e, now.with));
      setSecret("");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title={now.title ?? "Confirm this change"} onClose={() => now.answer(false)}>
      <form onSubmit={submit}>
        <DialogBody>
          <SecretInput
            by={now.with}
            value={secret}
            wrong={wrong}
            autoFocus
            onChange={(text) => {
              setSecret(text);
              setWrong("");
            }}
          />
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={() => now.answer(false)}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" busy={busy}>
            {now.button ?? "Confirm"}
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}

export { needOf };
