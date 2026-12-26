import { useState } from "react";
import { api } from "@/api/client";
import { say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { useKeys } from "@/api/keys";
import { useCan } from "@/api/session";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/choice";
import { NumberInput, Select } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { SkeletonRows } from "@/components/ui/skeleton";
import { Loaded } from "@/components/ui/states";
import { useConfirmed } from "@/confirm";
import { toast } from "@/lib/toast";
import { useReachables } from "../access/data";
import { nameIn } from "../access/model";
import { useAskModels, useAskSettings } from "./data";
import { type AskSettings, payerText } from "./model";

type Draft = Pick<AskSettings, "consumer" | "model" | "per_day">;

export function AskCard() {
  const query = useAskSettings();
  if (!query.may) return null;
  return (
    <Card title="Ask AI" id="ai">
      <Loaded what="Ask AI" query={query} loading={<SkeletonRows rows={3} />}>
        {(data) => <Editor key={`${data.consumer} ${data.model} ${data.per_day}`} data={data} />}
      </Loaded>
    </Card>
  );
}

function Editor({ data }: { data: AskSettings }) {
  const can = useCan();
  const readAgain = useReadAgain();
  const confirmed = useConfirmed({ title: "Change Ask AI?", button: "Save" });
  const keys = useKeys(can("keys"));
  const accounts = useReachables();
  const isOn = !!data.consumer;
  const [on, setOn] = useState(isOn);
  const [draft, setDraft] = useState<Draft>({ consumer: data.consumer, model: data.model, per_day: data.per_day || 100 });
  const [perDay, setPerDay] = useState(String(data.per_day || 100));
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const models = useAskModels(on ? draft.consumer : "");

  const key = keys.data?.consumers.find((one) => one.name === draft.consumer);
  const uses = payerText(draft.consumer, key && { pool: key.pool, accounts: key.accounts.map((one) => nameIn(accounts.all, one.id)) });
  const amount = Number(perDay);
  const rightAmount = Number.isInteger(amount) && amount >= 1 && amount <= 10_000;
  const dirty = on ? draft.consumer !== data.consumer || draft.model !== data.model || perDay !== String(data.per_day || 100) : isOn;
  const offered = models.data?.models ?? [];
  const chosen = offered.includes(draft.model);

  const send = async (next: Draft) => {
    if (busy) return;
    setBusy(true);
    setProblem("");
    try {
      if (!(await confirmed.run(() => api.put("/ask/settings", next)))) {
        if (!next.consumer) setOn(true);
        return;
      }
      await follow(next.consumer ? "ready" : "off");
      toast(next.consumer ? (isOn ? "Saved" : "Ask AI is on") : "Ask AI is off");
      await readAgain("ask", "config-versions", "history");
    } catch (e) {
      if (!next.consumer) setOn(true);
      setProblem(say(e, { consumer_gone: "This key is gone. Pick another one.", invalid_value: "The gateway does not take these values. Look at them again.", ask_key_not_exact: notExact }));
      void readAgain("ask");
    } finally {
      setBusy(false);
    }
  };

  const flip = (next: boolean) => {
    setOn(next);
    // off is one step, on needs a key and a model first
    if (!next && isOn) void send({ consumer: "", model: "", per_day: data.per_day });
  };

  return (
    <>
      <div className="set">
        <div>
          <span className="b">Ask AI</span>
          <p className="sm sec">The panel on the right, on every page</p>
        </div>
        <Switch label="Ask AI" on={on} disabled={busy} onChange={flip} />
      </div>
      {on && data.consumers.length === 0 && (
        <div className="set">
          <div>
            <span className="b">Who pays for it</span>
            <p className="sm sec">Ask AI needs a named key with chosen accounts or a pool, and there is none yet</p>
          </div>
          {can("keys", "change") && (
            <ButtonLink small to="/keys?new">
              Make a key
            </ButtonLink>
          )}
        </div>
      )}
      {on && data.consumers.length > 0 && (
        <>
          <div className="set wr">
            <div>
              <span className="b">Who pays for it</span>
              <p className="sm sec">A named key with chosen accounts or a pool{uses ? `. ${uses}` : ". Ask AI uses the accounts or the pool of that key"}</p>
            </div>
            <Select
              label="Who pays for it"
              value={draft.consumer}
              options={[...(draft.consumer ? [] : [{ value: "", label: "Pick a key" }]), ...[...new Set([...data.consumers, ...(data.consumer ? [data.consumer] : [])])].map((name) => ({ value: name, label: name }))]}
              onChange={(consumer) => setDraft({ ...draft, consumer })}
            />
          </div>
          <div className="set wr">
            <div>
              <span className="b">Model</span>
              {models.isError && (
                <p className="sm bad" role="alert">
                  {say(models.error, { models_unavailable: "The models of this key can't be read right now.", consumer_gone: "This key is gone. Pick another one.", ask_key_not_exact: notExact })}{" "}
                  <button type="button" className="lnk" onClick={() => void models.refetch()}>
                    Try again
                  </button>
                </p>
              )}
              {models.data && !offered.length && <p className="sm bad">This key reaches no model. Pick another one.</p>}
            </div>
            <Select
              label="Model"
              value={draft.model}
              options={[
                ...(draft.model ? [] : [{ value: "", label: draft.consumer ? "Pick a model" : "Pick a key first" }]),
                ...(draft.model && !chosen ? [{ value: draft.model, label: models.data ? `${draft.model}, not on this key` : draft.model }] : []),
                ...offered.map((one) => ({ value: one, label: one })),
              ]}
              onChange={(model) => setDraft({ ...draft, model })}
            />
          </div>
          <div className="set">
            <div>
              <span className="b">Questions a day</span>
              <p className="sm sec">For each person, 1 to 10,000</p>
              {!rightAmount && <p className="sm bad">Type a whole number from 1 to 10,000.</p>}
            </div>
            <NumberInput className="text-right w-28 phone:w-40" aria-label="Questions a day" min={1} max={10_000} value={perDay} aria-invalid={!rightAmount} onChange={(text) => setPerDay(text.trim())} />
          </div>
        </>
      )}
      {on && isOn && data.state === "no_key" && !dirty && (
        <div className="px-card pb-4">
          <Note tone="out" title="Ask AI does not work now">
            {data.consumers.includes(data.consumer)
              ? `The key ${data.consumer} has no working secret. Pick another key, or renew this one.`
              : `The key ${data.consumer} is gone, or it no longer has a pool or accounts chosen one by one. Pick another key.`}
          </Note>
        </div>
      )}
      {problem && (
        <p className="sm bad px-card pb-3" role="alert">
          {problem}
        </p>
      )}
      {on && dirty && data.consumers.length > 0 && (
        <div className="set justify-end">
          <Button
            small
            variant="ghost"
            onClick={() => {
              setOn(isOn);
              setPerDay(String(data.per_day || 100));
              setDraft({ consumer: data.consumer, model: data.model, per_day: data.per_day || 100 });
              setProblem("");
            }}
          >
            Undo
          </Button>
          <Button small variant="primary" busy={busy} disabled={!draft.consumer || !chosen || !rightAmount} onClick={() => void send({ ...draft, per_day: amount })}>
            Save
          </Button>
        </div>
      )}
    </>
  );
}

const notExact = "Ask AI needs a named key with chosen accounts or a pool. This key reaches accounts by a pattern or by its group, so pick another one.";

/** The gateway takes the change a second or two later. Not longer than it is worth waiting for */
async function follow(state: "ready" | "off") {
  for (let tries = 0; tries < 8; tries++) {
    const now = await api.get<{ state: string }>("/ask").catch(() => null);
    if (now?.state === state) return;
    await new Promise((done) => setTimeout(done, 500));
  }
}
