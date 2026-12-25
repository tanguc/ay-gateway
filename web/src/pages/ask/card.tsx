import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { api } from "@/api/client";
import { ApiError, say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { useMe } from "@/api/session";
import { Icon } from "@/components/icon";
import { Button, ButtonLink, TextButton } from "@/components/ui/button";
import { SecretBox } from "@/components/ui/copy";
import { Dialog, DialogBody, DialogFoot } from "@/components/ui/dialog";
import { useConfirmed } from "@/confirm";
import { missing, whyNot, type With } from "@/confirm/core";
import { cn } from "@/lib/cn";
import { askStays } from "@/shell/state";
import { accept, type Card, cardOf, dismiss, type Item, look, setCard } from "./chat";
import { doneOf, undoOf, yesOf } from "./words";

const waits = 5 * 60_000;

// how many cards are at something the panel must stay open for: a new key
// can come back, and closing now would lose it
let holds = 0;
function useHold(on: boolean) {
  useEffect(() => {
    if (!on) return;
    askStays.set(++holds > 0);
    return () => askStays.set(--holds > 0);
  }, [on]);
}

type Props = { item: Item & { type: "card" }; onLink: () => void };

/** What would change, and the two buttons. Nothing happens before a yes */
export function ChangeCard({ item, onLink }: Props) {
  const { card, said } = item;
  const [shown, setShown] = useState<Shown | null>(null);
  const [busy, setBusy] = useState(false);
  useHold(busy || !!shown);
  const [exact, setExact] = useState(false);
  const id = useId();

  useEffect(() => {
    if (card.state !== "open") return;
    // the clock of this device can be wrong, the gateway has the last word
    const left = Date.parse(card.expires) - Date.now();
    const timer = setTimeout(() => setCard(card.id, { card: { state: "expired" } }), left > 0 && left < waits ? left : waits);
    return () => clearTimeout(timer);
  }, [card.id, card.state, card.expires]);

  return (
    <section className="aic" aria-labelledby={id}>
      <div className="px-3 py-[11px]">
        <h3 id={id} className="font-semibold">
          {card.title}
        </h3>
        {card.text && (
          <p className="sm sec mt-1 flex gap-2">
            {card.destructive && card.state === "open" && <Icon name="tri" size={13} className="warn mt-[3px] shrink-0" />}
            <span>{card.text}</span>
          </p>
        )}
      </div>
      {card.changes.map((one, i) => (
        <div key={i} className="grid grid-cols-[84px_minmax(0,1fr)] gap-x-2.5 px-3 py-2">
          <span className="sm dim">{one.label}</span>
          <span>
            {one.before !== undefined && (
              <>
                <del className="dim">
                  <span className="vh">Before: </span>
                  {one.before}
                </del>
                <br />
                <span className="vh">After: </span>
              </>
            )}
            {one.after}
          </span>
        </div>
      ))}
      <div className="px-3 py-2">
        <TextButton className="st sm sec font-medium" aria-expanded={exact} onClick={() => setExact(!exact)}>
          <Icon name="down" size={12} className={exact ? undefined : "-rotate-90"} />
          The exact request
        </TextButton>
        {exact && (
          <pre className="num sec mt-1.5 text-[12px]/[18px] whitespace-pre-wrap">
            {card.operation.method} {card.operation.path}
            {card.operation.body && `\n${JSON.stringify(card.operation.body, null, 2)}`}
          </pre>
        )}
      </div>
      {card.state === "open" ? <Answer card={card} busy={busy} setBusy={setBusy} onSecret={setShown} /> : <Ended item={item} said={said} onLink={onLink} />}
      {shown && <Once {...shown} onClose={() => setShown(null)} />}
    </section>
  );
}

/** The password field when it is needed, and the buttons */
type AnswerProps = { card: Card; busy: boolean; setBusy: (on: boolean) => void; onSecret: (one: Shown) => void };

function Answer({ card, busy, setBusy, onSecret }: AnswerProps) {
  const readAgain = useReadAgain();
  const mine: With = useMe()?.person ? "password" : "admin_key";
  const [by, setBy] = useState<With | null>(card.confirm === "yes" ? mine : null);
  const [secret, setSecret] = useState("");
  const [wrong, setWrong] = useState("");
  const [typing, setTyping] = useState(card.type_name === "yes");
  const [name, setName] = useState("");
  const [problem, setProblem] = useState("");
  const sent = useRef(false);
  const id = useId();
  const words = yesOf(card);

  const go = async (e: FormEvent) => {
    e.preventDefault();
    if (sent.current) return;
    if (by && !secret) return setWrong(missing(by));
    if (typing && name.trim() !== card.typed_name) return setProblem("That is not the name.");
    sent.current = true;
    setBusy(true);
    setProblem("");
    setWrong("");
    try {
      const done = await accept(card, { ...(by && { [by]: secret }), ...(typing && { confirm_name: name.trim() }) });
      const once = onceOf(card, done.result);
      if (once) onSecret(once);
      setCard(card.id, { card: { state: "done", ...done.card } });
      void readAgain();
    } catch (e) {
      refused(e);
    } finally {
      setSecret("");
      setBusy(false);
      sent.current = false;
    }
  };

  const refused = (e: unknown) => {
    if (!(e instanceof ApiError)) return setProblem(say(e));
    if (e.code === "confirm_needed") {
      setBy(e.data.with === "admin_key" ? "admin_key" : "password");
      return;
    }
    if (["wrong_password", "wrong_key", "locked", "password_missing", "key_missing"].includes(e.code)) {
      const need = by ?? mine;
      setBy(need);
      return setWrong(whyNot(e, need));
    }
    if (e.code === "protected" || e.code === "name_mismatch") setTyping(true);
    const now = cardOf(e);
    const text = say(e, {
      unreachable: "The gateway does not answer. This may or may not be done, so look again once it is back.",
      card_expired: "This waited too long and was not done. Ask again.",
      card_used: "This was answered already, maybe in another tab.",
    });
    // it stays open only when the gateway says so
    if (now.state === "open" || e.code === "unreachable") setProblem(text);
    else setCard(card.id, { card: { state: "failed", ...now }, said: text });
  };

  const no = async () => {
    if (sent.current) return;
    sent.current = true;
    try {
      await dismiss(card);
    } catch (e) {
      setProblem(say(e, { unreachable: "The gateway does not answer. Nothing was changed." }));
    } finally {
      sent.current = false;
    }
  };

  return (
    <form onSubmit={go}>
      {typing && (
        <label className="fld px-3 py-2.5">
          <span className="lb">
            Type <span className="num">{card.typed_name}</span> to confirm
          </span>
          <input className="inp num" autoComplete="off" autoCapitalize="none" spellCheck={false} value={name} onChange={(e) => (setName(e.target.value), setProblem(""))} />
        </label>
      )}
      {by && (
        <label className="fld px-3 py-2.5">
          <span className="lb">{by === "password" ? "Your password" : "Admin key"}</span>
          <input
            className="inp num"
            type="password"
            autoComplete={by === "password" ? "current-password" : "off"}
            value={secret}
            onChange={(e) => (setSecret(e.target.value), setWrong(""))}
            aria-invalid={!!wrong}
            aria-describedby={`${id}-w`}
            autoFocus={card.confirm !== "yes"}
          />
          <span className={cn("sm", wrong ? "bad" : "sec")} id={`${id}-w`} role={wrong ? "alert" : undefined}>
            {wrong || "Only the gateway sees it, not the AI."}
          </span>
        </label>
      )}
      {problem && (
        <p className="sm bad px-3 pt-2.5" role="alert">
          {problem}{" "}
          {problem.startsWith("The gateway does not answer") && (
            <TextButton className="underline" onClick={() => void look().then(() => setProblem(""), refused)}>
              Look again
            </TextButton>
          )}
        </p>
      )}
      <div className={cn("flex gap-2 px-3 py-2.5", (by || typing) && "border-t border-border")}>
        <Button small variant={words.removes ? "remove" : "primary"} type="submit" busy={busy}>
          {words.yes}
        </Button>
        <Button small variant="ghost" disabled={busy} onClick={no}>
          Not now
        </Button>
      </div>
    </form>
  );
}

function Ended({ item, said, onLink }: { item: Item & { type: "card" }; said?: string; onLink: () => void }) {
  const { card, undone } = item;
  const readAgain = useReadAgain();
  const confirmed = useConfirmed({ title: "Take this back", button: "Undo" });
  const [problem, setProblem] = useState("");
  const undo = undoOf(card);
  const done = doneOf(card);

  if (card.state === "done" && !undone) {
    const back = async () => {
      if (!undo) return;
      setProblem("");
      try {
        if (!(await confirmed.run(() => api.post(undo.path, undo.body)))) return;
        setCard(card.id, { undone: true });
        void readAgain();
      } catch (e) {
        setProblem(say(e));
      }
    };
    return (
      <div className="px-3 py-2.5">
        <div className="flex items-center gap-[7px]" role="status">
          <Icon name="check" size={14} className="shrink-0 text-success" />
          <span className="grow">{done.text}</span>
          {undo && (
            <Button small busy={confirmed.busy} onClick={back}>
              Undo
            </Button>
          )}
          {!undo && done.link && (
            // the link closes the panel on a phone
            <span className="contents" onClick={onLink}>
              <ButtonLink small to={done.link.to}>
                {done.link.text}
              </ButtonLink>
            </span>
          )}
        </div>
        {problem && (
          <p className="sm bad mt-1.5" role="alert">
            {problem}
          </p>
        )}
      </div>
    );
  }
  const text = undone
    ? "Undone. Everything is as before."
    : card.state === "dismissed"
      ? "Not changed."
      : card.state === "expired"
        ? "Not changed. This waited too long, so ask again."
        : card.state === "running"
          ? "The gateway is doing this right now."
          : (said ?? "This did not work. Nothing was changed.");
  return (
    <p className={cn("sm px-3 py-2.5", card.state === "failed" ? "bad" : "sec")} role="status">
      {text}{" "}
      {card.state === "running" && (
        <TextButton className="underline" onClick={() => void look().catch(() => null)}>
          Look again
        </TextButton>
      )}
    </p>
  );
}

type Shown = { title: string; secret: string; button: string; note: string };

/** A new key or link in the answer of a change */
function onceOf(card: Card, result: Record<string, unknown> | undefined): Shown | null {
  if (typeof result?.key === "string" && result.key) {
    return { title: `The key of ${result.name ?? card.typed_name ?? "this app"}`, secret: result.key, button: "Copy key", note: "Put it into the app now. It is shown this one time, and the AI never sees it." };
  }
  if (typeof result?.link === "string" && result.link) {
    return { title: "The link", secret: result.link, button: "Copy link", note: "Send it to the person it is for. It is shown this one time, works once, and the AI never sees it." };
  }
  return null;
}

function Once({ title, secret, button, note, onClose }: Shown & { onClose: () => void }) {
  return (
    <Dialog title={title} width={520} stay onClose={onClose}>
      <DialogBody>
        <p className="sec">{note}</p>
        <SecretBox secret={secret} button={button} />
      </DialogBody>
      <DialogFoot>
        <Button onClick={onClose}>Done, I have it</Button>
      </DialogFoot>
    </Dialog>
  );
}
