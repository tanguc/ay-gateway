import { type ReactNode, useState } from "react";
import { leftOf } from "@/api/accounts";
import { part } from "@/api/client";
import { useModels } from "@/api/models";
import { useCan } from "@/api/session";
import { type Forecast, useForecast } from "@/api/usage";
import { Button, TextButton, TextLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogFoot } from "@/components/ui/dialog";
import { Left } from "@/components/ui/limit";
import { Note } from "@/components/ui/note";
import { cn } from "@/lib/cn";
import { useNow, useTimes } from "@/lib/format";
import { list } from "@/lib/words";
import { ShareBar } from "./choose";
import { TypeName } from "./fields";
import { blindNote, blindText, howFull, type Row } from "./logic";
import { followersOf, nextOf, orderLabel, sentence, type Turn, turnsOf, whyNot } from "./turns";
import { useUndo } from "./undo";

const most = 10;

type Props = {
  row: Row;
  /** may this person change it here */
  may: boolean;
  /** why not, when only an owner may */
  owners?: string;
  /** can it use the accounts of another key */
  mayFollow: boolean;
  onChange: (asSame: boolean) => void;
};

/** The one card about the accounts of a key: which answer, in what order, and what happens at a limit */
export function WhoAnswers({ row, may, owners, mayFollow, onChange }: Props) {
  const can = useCan();
  const forecast = useForecast(can("usage") && can("accounts"));
  const [all, setAll] = useState(false);
  const { key } = row;
  const order = key?.answers?.order ?? "gateway";
  const same = key?.answers?.same_as;
  const followers = followersOf(row);
  const next = nextOf(key?.answers);
  const models = useModels("", can("accounts") && next.on);
  const turns = turnsOf(row);
  const shown = all ? turns : turns.slice(0, most);
  const height = shown.length * 64;
  const share = order === "by-share" && turns.length > 1;
  // with one after the other, the first that can is the one that answers
  const now = order === "fill-first" ? turns.findIndex((t) => !whyNot(t)) : -1;
  const waits = (i: number) => (order === "fill-first" && i !== now) || (share && !turns[i]!.share);
  const blind = row.blind && (turns.length > 0 || row.kind !== "named");
  const about = (
    <>
      {same ? (
        <>
          Same accounts as{" "}
          <TextLink to={`/keys/${part(same)}`} className="underline">
            {same}
          </TextLink>
          {turns.length > 1 && `, ${orderLabel(order).toLowerCase()}`}
        </>
      ) : (
        (turns.length > 1 || blind) && row.kind === "named" && orderLabel(order)
      )}
    </>
  );
  return (
    <Card title="Who answers" action={may && <Button small aria-label="Change who answers" onClick={() => onChange(false)}>Change</Button>}>
      <div className="px-card pb-3 [overflow-wrap:anywhere]">
        <p className="sec empty:hidden">{about}</p>
        <p className="b">{blind ? `${blindText(row)}. ${blindNote}` : sentence(turns, order, next.on)}</p>
        {next.on && next.models.length > 0 && <p className="sec">When none of them can serve a model, {list(next.models.map((id) => models.data?.find((m) => m.id === id)?.name || id), 4)} {next.models.length === 1 ? "answers" : "answer"} in its place.</p>}
        {share && !blind && (
          <div className="mt-3">
            <ShareBar parts={turns.map((t) => t.share ?? 0)} />
          </div>
        )}
      </div>
      {!blind && shown.length > 0 && (
        <div className="wire">
          <div className="plug">
            <span className="b">{row.name}</span>
            <span className="num text-[12px]">{row.shown}</span>
          </div>
          <svg className="cab hm" viewBox={`0 0 110 ${height}`} preserveAspectRatio="none" aria-hidden="true" fill="none">
            {shown.map((t, i) => {
              const [mid, y, tone] = [height / 2, i * 64 + 32, sockOf(t)];
              return <path key={t.id} d={`M0 ${mid}C55 ${mid} 55 ${y} 110 ${y}`} stroke={tone === "no" ? "var(--destructive)" : waits(i) ? "var(--input)" : tone === "lo" ? "var(--primary)" : "var(--foreground)"} strokeWidth={waits(i) ? 2 : 4} vectorEffect="non-scaling-stroke" strokeDasharray={tone === "no" ? "3 8" : undefined} />;
            })}
          </svg>
          <ol className="min-w-0">
            {shown.map((t, i) => (
              <Socket key={t.id} turn={t} place={share ? `${t.share ?? 0}%` : order === "fill-first" && turns.length > 1 ? String(i + 1) : ""} waits={waits(i)} forecast={forecast.data} seen={can("accounts")} />
            ))}
          </ol>
        </div>
      )}
      {turns.length > most && !blind && (
        <p className="px-card pb-4">
          <TextButton className="underline" onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `Show all ${turns.length} accounts`}
          </TextButton>
        </p>
      )}
      {key?.answers?.differs && (
        <div className="px-card pb-4">
          <Note tone="look" title="Somebody changed its accounts in the config file">
            It reaches only what both places name. {same ? `Change ${same} and save, also without another change, to put it right.` : "Change and save them, also as they are, to put it right."}
          </Note>
        </div>
      )}
      {may && key?.undo && <Undo row={row} at={key.undo.at} />}
      <div className="sm sec flex flex-col gap-1 border-t border-border px-card py-3 empty:hidden [overflow-wrap:anywhere]">
        {followers.length > 0 && (
          <p>
            <Links names={followers} /> {followers.length === 1 ? "uses" : "use"} the same accounts, so a change here changes {followers.length === 1 ? "it" : "them"} too.
          </p>
        )}
        {owners && <p>{owners}</p>}
        {key?.template && <p>Its accounts, models and limits come from the template {key.template} in the config file. A change there reaches every key that uses it.</p>}
        {row.kind !== "named" && <p>Nobody chose these accounts, so it reaches all of {row.group}, also accounts you add later.</p>}
        {may && !same && !followers.length && mayFollow && (
          <p>
            <TextButton className="underline" onClick={() => onChange(true)}>
              Use the same accounts as another key
            </TextButton>
          </p>
        )}
      </div>
    </Card>
  );
}

function Links({ names }: { names: string[] }) {
  const [all, setAll] = useState(false);
  const shown = all || names.length <= 6 ? names : names.slice(0, 5);
  const rest = names.length - shown.length;
  const link = (name: string): ReactNode => (
    <TextLink key={name} to={`/keys/${part(name)}`} className="underline">
      {name}
    </TextLink>
  );
  return (
    <>
      {shown.map((name, i) => [i > 0 && (i === shown.length - 1 && !rest ? " and " : ", "), link(name)])}
      {rest > 0 && (
        <>
          {" and "}
          <TextButton className="underline" onClick={() => setAll(true)}>
            {rest} more
          </TextButton>
        </>
      )}
    </>
  );
}

function sockOf(t: Turn): "no" | "lo" | "" {
  const why = whyNot(t);
  if (why) return why === "is at its limit" || why === "rests for a moment" ? "lo" : "no";
  return howFull(t).tone === "low" ? "lo" : "";
}

function Socket({ turn: t, place, waits, forecast, seen }: { turn: Turn; place: string; waits: boolean; forecast?: Forecast[]; seen: boolean }) {
  const now = useNow();
  const times = useTimes();
  const tone = sockOf(t);
  const { account: a } = t;
  const week = a ? leftOf(a, "week") : null;
  const five = a ? leftOf(a, "5h") : null;
  const resets = a?.limits.find((l) => ["7d", "week", "weekly", "seven_day"].includes(l.window))?.resets_at ?? a?.limits.find((l) => ["5h", "five_hour"].includes(l.window))?.resets_at;
  // the window that ends first is the one that matters
  const mine = (forecast ?? []).filter((f) => f.account === t.id || f.account === a?.id);
  const out = mine.filter((f) => f.state === "runs_out" && f.runs_out_at).sort((x, y) => x.runs_out_at!.localeCompare(y.runs_out_at!))[0];
  const done = mine.find((f) => f.state === "used_up");
  const until = a?.until && Date.parse(a.until) > now.getTime() ? ` until ${times.moment(a.until, now)}` : "";
  let then: { text: string; className: string };
  if (t.gone) then = { text: "Gone from the gateway", className: "bad" };
  else if (tone === "no") then = { text: howFull(t).text, className: "bad" };
  else if (a?.state === "resting") then = { text: `Rests${until}`, className: "warn b" };
  else if (done) then = { text: `Limit reached, resets ${times.until(done.resets_at, now)}`, className: "low b" };
  else if (a?.state === "limit_reached") then = { text: `Limit reached${until}`, className: "low b" };
  else if (out) then = { text: `Out ${times.until(out.runs_out_at, now)}`, className: "low b" };
  else if (resets) then = { text: `${mine.some((f) => f.state === "lasts") ? "Lasts, resets" : "Resets"} ${times.until(resets, now)}`, className: "sec" };
  else then = { text: seen && a ? "Works" : "", className: "sec" };
  return (
    <li className="so">
      <span className={cn("sock num", tone, place && "plc", place.endsWith("%") && "sh", waits && "wa")} aria-hidden={!place.endsWith("%")}>
        {place}
      </span>
      <span className="nam">
        <span className="b block [overflow-wrap:anywhere]">{t.name}</span>
        <span className="sm dim block">
          {t.kind}
          {a?.plan && `, ${a.plan}`}
        </span>
      </span>
      {seen && !t.gone && (
        <span className="lft">
          {week !== null || five !== null ? <Left left={week ?? five}>{week !== null ? "of the week left" : "of 5 hours left"}</Left> : <span className="sm dim">{tone === "no" ? "No numbers" : "No limit known"}</span>}
        </span>
      )}
      <span className={cn("thn sm", then.className)}>{then.text}</span>
    </li>
  );
}

/** The gateway keeps the change before for 7 days */
function Undo({ row, at }: { row: Row; at: string }) {
  const now = useNow();
  const times = useTimes();
  const undo = useUndo();
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState("");
  // a key made outside of the back office changes only with its name typed
  const typing = !!row.key?.protected;
  const ago = now.getTime() - Date.parse(at);
  if (!(ago < 7 * 24 * 3600_000)) return null;
  return (
    <div className="flex items-center justify-between gap-3 border-t border-border px-card py-2.5">
      <span className="sm sec" role="status">
        Changed {ago < 120_000 ? "just now" : times.ago(at, now)}
      </span>
      <Button small busy={undo.busy} aria-label="Undo the last change of who answers" onClick={() => (typing ? setAsking(true) : void undo.run(row.name))}>
        Undo
      </Button>
      {asking && (
        <Dialog title={`Take back the change of ${row.name}?`} onClose={() => setAsking(false)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (typed === row.name && (await undo.run(row.name, typed))) setAsking(false);
            }}
          >
            <DialogBody>
              <p className="sec">This key was made outside of the back office, so type its name.</p>
              <TypeName word={row.name} value={typed} onChange={setTyped} />
            </DialogBody>
            <DialogFoot>
              <Button variant="ghost" onClick={() => setAsking(false)}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" busy={undo.busy} disabled={typed !== row.name}>
                Undo
              </Button>
            </DialogFoot>
          </form>
        </Dialog>
      )}
    </div>
  );
}
