import { useState } from "react";
import type { Account } from "@/api/accounts";
import { api } from "@/api/client";
import { say } from "@/api/errors";
import type { Key } from "@/api/keys";
import { useCan } from "@/api/session";
import { Icon } from "@/components/icon";
import { Button, ButtonLink, TextButton, TextLink } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy";
import { DialogBody, DialogFoot, Sheet } from "@/components/ui/dialog";
import { Note } from "@/components/ui/note";
import { cn } from "@/lib/cn";
import { count, useTimes } from "@/lib/format";
import { keyName } from "@/lib/words";
import { askedOf, type Part } from "./asked";
import { type Entry, type Names, type Step, stepsOf, tell, why } from "./data";

type Props = {
  /** missing when it is no longer kept */
  one?: Entry;
  /** does the gateway keep the text of failed requests? */
  keeps?: boolean;
  name: Names;
  mine?: Key;
  accounts?: Account[];
  onOlder?: () => void;
  onNewer?: () => void;
  onClose: () => void;
};

export function OneRequest({ one, keeps, name, mine, accounts, onOlder, onNewer, onClose }: Props) {
  const times = useTimes();
  if (!one) {
    return (
      <Sheet title="Nothing is kept of this request" onClose={onClose}>
        <DialogBody className="grow">
          <p className="sec">It may have worked in the end, or newer ones took its place.</p>
        </DialogBody>
        <DialogFoot>
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </DialogFoot>
      </Sheet>
    );
  }
  const refused = one.result === "refused";
  const day = (at: string) => (times.dayKey(at) === times.dayKey() ? `today at ${times.exact(at)}` : `on ${times.exact(at)}`);
  const sub =
    `${keyName(one.consumer)} asked for ${one.model || "a model"}, ` +
    (one.count && one.count > 1 ? `${count(one.count)} times${one.first_time ? `, first ${day(one.first_time)}, last ${day(one.time)}` : `, last ${day(one.time)}`}` : day(one.time));
  const told = tell(one, name, mine, accounts);
  return (
    <Sheet title={refused ? "Refused by the gateway" : one.result === "worked" ? "Answered after another try" : `Failed: ${why(one).toLowerCase()}`} sub={<span className="[overflow-wrap:anywhere]">{sub}</span>} onClose={onClose}>
      <DialogBody className="grow">
        <div>
          <p className="text-[17px]/[25px] [overflow-wrap:anywhere]">{told.text}</p>
          {told.fix && (
            <ButtonLink to={told.fix.to} className="mt-3 max-w-full">
              <span className="truncate">{told.fix.text}</span>
            </ButtonLink>
          )}
        </div>
        <div>
          <h3 className="mb-2.5">What happened</h3>
          <Steps list={stepsOf(one, name)} />
        </div>
        <Asked one={one} keeps={keeps} />
        <ForBuilder one={one} name={name} />
      </DialogBody>
      <DialogFoot>
        <Button variant="ghost" disabled={!onOlder} onClick={onOlder}>
          Older
        </Button>
        <Button variant="ghost" disabled={!onNewer} onClick={onNewer}>
          Newer
        </Button>
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      </DialogFoot>
    </Sheet>
  );
}

const dots = { start: "or", bad: "no", ok: "", end: "sk1" };

function Steps({ list }: { list: Step[] }) {
  return (
    <ol className="stp">
      {list.map((step, i) => (
        <li key={i}>
          <span className={cn("dot1", dots[step.tone])} aria-hidden="true" />
          <div className="[overflow-wrap:anywhere]">
            <p className="b">{step.title}</p>
            <p className="sm sec">{step.text}</p>
          </div>
          {step.at !== undefined && <span className="num dim sm">{(step.at / 1000).toFixed(2)} s</span>}
        </li>
      ))}
    </ol>
  );
}

/** The text of the request. Private, so it is asked for with a click and kept only while this is open */
function Asked({ one, keeps }: { one: Entry; keeps?: boolean }) {
  const can = useCan();
  const [parts, setParts] = useState<Part[] | null>(null);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const show = async () => {
    setBusy(true);
    setProblem("");
    try {
      setParts((await api.get<{ parts: Part[] }>("/logs/requests/text", { query: { id: one.request_id } })).parts);
    } catch (e) {
      setProblem(say(e, { log_gone: "The text is no longer kept.", log_too_large: "It is too large to open here. It is in the log folder of the gateway." }));
    } finally {
      setBusy(false);
    }
  };

  const note = (text: string) => <p className="sec">{text}</p>;
  const body = () => {
    if (one.result === "refused") return note("Not kept. When the gateway refuses a request itself, it only counts it.");
    if (!can("texts")) return note("Your role does not show what people ask. An owner can give you that right.");
    if (parts) {
      const text = askedOf(parts);
      return (
        <>
          {text && !all ? <p className="num max-h-[360px] overflow-y-auto [overflow-wrap:anywhere] whitespace-pre-wrap" tabIndex={0}>{text}</p> : <Parts list={parts} />}
          <div className="flex flex-wrap gap-2">
            <Button small onClick={() => (setParts(null), setAll(false))}>
              Hide
            </Button>
            {text && (
              <Button small variant="ghost" onClick={() => setAll(!all)}>
                {all ? "Only the question" : "Everything that was kept"}
              </Button>
            )}
          </div>
        </>
      );
    }
    if (keeps === false) {
      return (
        <p className="sec">
          It can't be opened here: this gateway does not keep the text of failed requests.{" "}
          {can("settings") && (
            <TextLink to="/settings#logs" className="font-normal underline">
              Settings says what it keeps
            </TextLink>
          )}
        </p>
      );
    }
    if (!one.has_text) return note("Not kept. The gateway keeps the text of the newest failed requests only.");
    return (
      <>
        {note("It can hold private content, of the person who uses this key. Open it only if the reason above is not enough. History shows who looked.")}
        <Button small className="self-start" busy={busy} onClick={show}>
          Show it anyway
        </Button>
        {problem && (
          <p className="sm bad" role="alert">
            {problem}
          </p>
        )}
      </>
    );
  };
  return (
    <Note className="flex-col gap-2.5">
      <h3>What was asked</h3>
      {body()}
    </Note>
  );
}

const titles: Record<string, string> = {
  "REQUEST INFO": "The request",
  HEADERS: "Headers",
  "REQUEST BODY": "What the app sent",
  "API REQUEST": "What the provider got",
  "API RESPONSE": "What the provider answered",
  "API ERROR RESPONSE": "The error of the provider",
  RESPONSE: "What the app got",
  "WEBSOCKET TIMELINE": "Messages of the app",
  "API WEBSOCKET TIMELINE": "Messages of the provider",
};

function Parts({ list }: { list: Part[] }) {
  if (!list.length) return <p className="sec">The file is empty.</p>;
  return list.map((part, i) => {
    const [, kind = part.title, n] = /^(.*?)(?: (\d+))?$/.exec(part.title) ?? [];
    return (
      <div key={i}>
        <h4 className="sm sec">
          {titles[kind] ?? kind}
          {n && `, ${n}`}
        </h4>
        <pre className="num mt-1 max-h-[300px] overflow-y-auto text-[12px]/[18px] [overflow-wrap:anywhere] whitespace-pre-wrap" tabIndex={0}>
          {part.text}
        </pre>
        {part.cut && <p className="sm dim">Too long to show all of it.</p>}
      </div>
    );
  });
}

function ForBuilder({ one, name }: { one: Entry; name: Names }) {
  const [open, setOpen] = useState(false);
  const refused = one.result === "refused";
  const last = one.tries.at(-1);
  const error = one.error ?? last?.error;
  const facts: [string, string, boolean?][] = [];
  if (one.request_id) facts.push(["Request", one.request_id]);
  if (error?.status) facts.push(["Answer", String(error.status)]);
  facts.push(["Said by", refused || one.result === "canceled" || !last ? "The gateway" : name(last.account), true]);
  if (error?.code || error?.kind) facts.push(["Reason", error.code || error.kind]);
  if (one.model) facts.push(["Model", one.model]);
  facts.push(["Stream", one.stream ? "yes" : "no", true]);
  return (
    <Note className="flex-col gap-2.5">
      <TextButton className="st" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="down" size={14} className={open ? undefined : "-rotate-90"} />
        For the person who builds the app
      </TextButton>
      {open && (
        <>
          <div>
            {facts.map(([what, text, plain]) => (
              <div className="kv" key={what}>
                <span className="sec">{what}</span>
                <span className={plain ? undefined : "num"}>{text}</span>
              </div>
            ))}
          </div>
          <span className="self-start">
            <CopyButton text={facts.map(([what, text]) => `${what}: ${text}`).join("\n")}>Copy it all</CopyButton>
          </span>
        </>
      )}
    </Note>
  );
}
