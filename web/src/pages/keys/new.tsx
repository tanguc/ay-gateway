import { useState } from "react";
import { api, part } from "@/api/client";
import { isCode, say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import type { KeyList, KeyRules } from "@/api/keys";
import { useCan } from "@/api/session";
import { Button } from "@/components/ui/button";
import { DialogBody, DialogFoot, Sheet } from "@/components/ui/dialog";
import { Field, Select, TextField } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { useConfirmed } from "@/confirm";
import { toast } from "@/lib/toast";
import { usePools } from "./data";
import { type Expiry, ExpiryField, expiryRule, LimitsField, limitRules, limitsText, limitsWrong, ModelsField, noSource, Problem, SourceField, sourceBody, sourceMissing, sourceText } from "./fields";
import { badName, type Choice, rulesDiff } from "./logic";
import { KeySecret } from "./secret";

const ready = ["Claude Code", "Codex", "Cursor", "OpenCode"];
const mine = "My own app";

type Made = { name: string; secret: string; app: string; /** what is not set yet */ rest: KeyRules | null; why: string };

/** The accounts a source stands for */
export function useReach(source: { by: string; ids: string[]; pool: string }) {
  const pools = usePools(source.by === "pool");
  return source.by === "pool" ? (pools.data?.pools.find((p) => p.name === source.pool)?.accounts.map((a) => a.id) ?? []) : source.ids;
}

/** The form for a new key, then the key. Draw it outside of what a new answer of the gateway can replace */
export function NewKey({ list, choices, onClose }: { list?: KeyList; choices: Choice[]; onClose: () => void }) {
  const can = useCan();
  const readAgain = useReadAgain();
  const confirmed = useConfirmed();
  const [name, setName] = useState("");
  const [app, setApp] = useState("");
  const [own, setOwn] = useState("");
  const [person, setPerson] = useState("");
  const [source, setSource] = useState(noSource);
  const [models, setModels] = useState<string[] | null>(null);
  const [limits, setLimits] = useState(limitsText());
  const [expiry, setExpiry] = useState<Expiry>("90");
  const [tried, setTried] = useState(false);
  const [lost, setLost] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [made, setMade] = useState<Made | null>(null);
  const reach = useReach(source);

  const taken = !!list?.consumers.some((k) => k.name === name);
  const wrongName = taken ? "This name is taken. Pick another one." : badName(name) ? "Use lower-case letters, digits, dashes and underscores. Start with a letter or a digit." : "";
  const noModel = models?.length === 0 ? "Pick at least one model, or allow all." : "";
  const missing = sourceMissing(source);
  const called = (app === mine ? own.trim() : app) || "";
  const complete = !wrongName && !missing && !noModel && !limitsWrong(limits);

  const setRules = async (key: string, rules: KeyRules): Promise<string> => {
    try {
      return (await confirmed.run(() => api.patch(`/consumers/${part(key)}/rules`, rules))) ? "" : "You left the box.";
    } catch (e) {
      return say(e);
    }
  };

  const make = async () => {
    setTried(true);
    if (!complete || busy) return;
    setBusy(true);
    setProblem("");
    try {
      const note = [called, person.trim()].filter(Boolean).join(", ");
      const rules = rulesDiff(null, { models, ...limitRules(limits), ...expiryRule(expiry) });
      const answer = await confirmed.run(() => api.post<{ name: string; key: string }>("/consumers", { name, ...sourceBody(source), ...(note && { note }) }));
      if (!answer) return;
      // nobody has the key until its limits are set, or until this page says they are not
      const why = Object.keys(rules).length ? await setRules(name, rules) : "";
      setMade({ name, secret: answer.key, app: called || "my app", rest: why ? rules : null, why });
      void readAgain("keys", "accounts", "pools", "models");
    } catch (e) {
      // the answer of the first try may be lost, not the key
      if (isCode(e, "unreachable")) setLost(true);
      setProblem(say(e, lost ? { name_in_use: `The key ${name} is there already, maybe from the try before. Open it and renew it to get a key you can see.` } : {}));
      void readAgain("keys");
    } finally {
      setBusy(false);
    }
  };

  if (made) {
    const again = async () => {
      if (!made.rest || busy) return;
      setBusy(true);
      const why = await setRules(made.name, made.rest);
      setBusy(false);
      setMade({ ...made, why, rest: why ? made.rest : null });
      if (!why) {
        toast("The limits are set");
        void readAgain("keys", "models");
      }
    };
    return (
      <KeySecret
        title={`Key for ${made.name}`}
        name={made.name}
        app={made.app}
        secret={made.secret}
        below="Lost it later? Renew the key to get another one."
        onClose={onClose}
        problem={
          made.rest && (
            <Note
              tone="out"
              role="alert"
              title="The key is made, but not its models, limits and end date"
              action={
                <Button small busy={busy} onClick={again}>
                  Set them now
                </Button>
              }
            >
              {made.why} Until then it has no limits.
            </Note>
          )
        }
      />
    );
  }

  return (
    <Sheet title="New key" sub="You see the key once, on the next step." stay onClose={onClose}>
      <form
        className="contents"
        onSubmit={(e) => {
          e.preventDefault();
          void make();
        }}
      >
        <DialogBody className="grow">
          <TextField label="Name" value={name} onChange={(text) => setName(text.toLowerCase().replace(/\s+/g, "-"))} placeholder="shop-bot" error={taken || (tried && wrongName) ? wrongName : undefined} autoFocus spellCheck={false} autoCapitalize="none" maxLength={63} />
          <div className="two gap-3.5! phone:grid-cols-2!">
            <Field label="Which app is it for?">{(tie) => <Select {...tie} value={app} onChange={setApp} options={[{ value: "", label: "Pick the app" }, ...[...ready, mine].map((one) => ({ value: one, label: one }))]} />}</Field>
            <TextField
              label={
                <>
                  Person <span className="dim font-normal">optional</span>
                </>
              }
              value={person}
              onChange={setPerson}
              placeholder="Alex"
              maxLength={80}
            />
          </div>
          <p className="sm sec -mt-2">This goes into the setup prompt and the note. After the first request, Keys shows the app the gateway sees.</p>
          {app === mine && <TextField label="What is your app called?" value={own} onChange={setOwn} placeholder="Shop bot" maxLength={80} />}
          <SourceField value={source} onChange={setSource} choices={choices} main={list?.default_scope ?? "main"} />
          <ModelsField value={models} onChange={setModels} reach={reach} mayList={can("accounts")} error={tried ? noModel : ""} />
          <LimitsField value={limits} onChange={setLimits} noStore={list?.limits_available === false} />
          <ExpiryField value={expiry} onChange={setExpiry} />
        </DialogBody>
        {problem && (
          <div className="px-[22px] pb-3">
            <Problem text={problem} />
          </div>
        )}
        <DialogFoot>
          <span className={`sm grow self-center [overflow-wrap:anywhere] ${tried && missing ? "bad" : "sec"}`} role={tried && missing ? "alert" : undefined}>
            <span className="line-clamp-2">{tried && !missing && wrongName ? "Look at the name" : sourceText(source, choices)}</span>
          </span>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" busy={busy}>
            Make the key
          </Button>
        </DialogFoot>
      </form>
    </Sheet>
  );
}
