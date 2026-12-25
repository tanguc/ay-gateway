import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "wouter";
import type { Account } from "@/api/accounts";
import { api } from "@/api/client";
import { useKeys } from "@/api/keys";
import { useModels } from "@/api/models";
import { useCan } from "@/api/session";
import { Card } from "@/components/ui/card";
import { Field, Select, TextField } from "@/components/ui/field";
import { Loaded } from "@/components/ui/states";
import { cn } from "@/lib/cn";
import { useNow, useTimes } from "@/lib/format";
import { keyName } from "@/lib/words";
import { type Answer, headline, namer, type Step, steps } from "./logic";

/** The dry run: which account a key would get for a model, and why not the others */
export function WhoAnswers({ accounts, shares, unsaved }: { accounts?: Account[]; shares?: Map<string, number>; unsaved: boolean }) {
  const can = useCan();
  const [query, setQuery] = useSearchParams();
  const change = (name: string, value: string) =>
    setQuery(
      (now) => {
        const next = new URLSearchParams(now);
        next.set(name, value);
        return next;
      },
      { replace: true },
    );
  const keys = useKeys();
  const names = [...(keys.data?.unnamed_list ?? []).flatMap((k) => k.usage_name ?? []), ...(keys.data?.consumers ?? []).map((k) => k.name)];
  const key = query.get("key") || names[0] || "";
  // all models, so one that this key can't have is there too
  const everything = can("accounts");
  // the gateway lists models only with the right to see accounts. Without it the name is typed
  const models = useModels("", everything);
  const model = query.get("model") || models.data?.[0]?.id || "";
  const answer = useQuery({
    queryKey: ["routing", key, model],
    queryFn: ({ signal }) => api.get<Answer>("/routing/answers", { query: { consumer: key, model }, signal }),
    enabled: !!key && !!model,
    staleTime: 0,
    refetchInterval: 60_000,
  });
  const keyOptions = (names.includes(key) || !key ? names : [key, ...names]).map((name) => ({ value: name, label: keyName(name) }));
  const ids = models.data?.map((m) => ({ value: m.id, label: m.name || m.id })) ?? [];
  const modelOptions = ids.some((m) => m.value === model) || !model ? ids : [{ value: model, label: model }, ...ids];
  const label = modelOptions.find((m) => m.value === model)?.label ?? model;

  return (
    <Card label="Who answers?" className="pad">
      <h2>Who answers?</h2>
      <p className="sec mt-0.5 mb-3">Nothing is sent. It shows what would happen right now.{unsaved && " Your changes count once they are saved."}</p>
      {keys.data && !names.length ? (
        <p className="sec">No key yet.</p>
      ) : everything && models.data && !models.data.length && !model ? (
        <p className="sec">No models yet. They come with the first account.</p>
      ) : (
        <>
          <Loaded what="The keys" query={keys}>
            {() =>
              everything ? (
                <Loaded what="The models" query={models}>
                  {() => (
                    <div className="mb-[18px] grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-2.5">
                      <Field label="Key">{({ id }) => <Select id={id} value={key} options={keyOptions} onChange={(to) => change("key", to)} />}</Field>
                      <Field label="Model">{({ id }) => <Select id={id} value={model} options={modelOptions} onChange={(to) => change("model", to)} />}</Field>
                    </div>
                  )}
                </Loaded>
              ) : (
                <div className="mb-[18px] grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-2.5">
                  <Field label="Key">{({ id }) => <Select id={id} value={key} options={keyOptions} onChange={(to) => change("key", to)} />}</Field>
                  <TextField label="Model" hint="The name a request asks for" value={model} onChange={(to) => change("model", to.trim())} autoCapitalize="none" spellCheck={false} />
                </div>
              )
            }
          </Loaded>
          {key && model && (
            <Loaded what="The answer" query={answer}>
              {(data) => <Way answer={data} model={label} keyId={key} keys={keys.data} accounts={accounts} shares={shares} />}
            </Loaded>
          )}
        </>
      )}
    </Card>
  );
}

const dots: Record<Step["kind"], string> = { key: "or", yes: "", no: "no", skip: "sk1" };

function Way({ answer, model, keyId, keys, accounts, shares }: { answer: Answer; model: string; keyId: string; keys: ReturnType<typeof useKeys>["data"]; accounts?: Account[]; shares?: Map<string, number> }) {
  const times = useTimes();
  const now = useNow();
  return (
    <>
      <p className="big mb-3.5 [overflow-wrap:anywhere]" role="status">
        {headline(answer, namer(answer, accounts))}
      </p>
      <ol className="stp">
        {steps({ answer, model, key: keyId, keys, accounts, shares, times, now }).map((one) => (
          <li key={one.id}>
            <span className={cn("dot1", dots[one.kind])} />
            <div className="[overflow-wrap:anywhere]">
              <p className="b">{one.title}</p>
              <p className="sm sec">{one.text}</p>
            </div>
          </li>
        ))}
      </ol>
      {!!answer.notes?.length && <p className="sm sec mt-3">A plugin takes part in the choice, so it can turn out differently.</p>}
    </>
  );
}
