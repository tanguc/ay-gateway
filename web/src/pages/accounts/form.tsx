import type { ReactNode } from "react";
import type { AccountGroup } from "@/api/accounts";
import { Icon } from "@/components/icon";
import { Checkbox, RadioCards, Segmented } from "@/components/ui/choice";
import { Note } from "@/components/ui/note";
import { ms, plural } from "@/lib/format";
import { list } from "@/lib/words";
import type { CheckAnswer, Reach } from "./api";
import { type Rank, rankName } from "./logic";

export function RankField({ value, onChange, children }: { value: Rank; onChange: (rank: Rank) => void; children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-1.5">
      <span className="lb">Rank</span>
      <Segmented label="Rank" value={value} onChange={onChange} items={(["high", "normal", "low"] as const).map((r) => ({ value: r, label: rankName[r] }))} />
      <p className="sm sec">{children}</p>
    </div>
  );
}

const groupNote = (g: AccountGroup, main: string) => {
  const who = g.default ? "Every key can be given its accounts." : `Only for keys of ${g.name}, next to the accounts of ${main}.`;
  return g.keys ? `${who} ${plural(g.keys, "key")} without a list ${g.keys === 1 ? "reaches" : "reach"} all of it.` : who;
};

/** The groups of the access rules. Nothing to choose with only one */
export function GroupField({ groups, value, onChange }: { groups: AccountGroup[]; value: string; onChange: (name: string) => void }) {
  if (groups.length < 2) return null;
  const main = groups.find((g) => g.default)?.name ?? "main";
  const apart = groups.filter((g) => !g.default).map((g) => g.name);
  return (
    <div className="flex flex-col gap-1.5">
      <span className="lb">Group</span>
      <RadioCards label="Group" value={value} onChange={onChange} items={groups.map((g) => ({ value: g.name, label: g.name, note: groupNote(g, main) }))} />
      {apart.length > 1 && <p className="sm sec">Accounts of {list(apart)} never answer for each other.</p>}
    </div>
  );
}

export function Optional({ children }: { children: ReactNode }) {
  return (
    <>
      {children} <span className="font-normal sec">optional</span>
    </>
  );
}

export function Problem({ children }: { children: ReactNode }) {
  return (
    children && (
      <p className="sm bad [overflow-wrap:anywhere]" role="alert">
        {children}
      </p>
    )
  );
}

/** Who can use a new account at once, before anybody gives it to a key */
export function whoReaches(reach: Reach | undefined) {
  if (!reach) return "";
  if (reach.anyone) return "The gateway takes requests without a key now, so anybody can use this account.";
  if (reach.limits === "unlimited") return "The access rules are not running, so every key can use it at once.";
  if (reach.limits === "closed" || reach.limits === "refused") return "The access rules don't run, so every request is refused. Nobody can use it until they do.";
  const parts = [reach.named?.length ? list(reach.named) : "", reach.whole ? plural(reach.whole, "key without a list", "keys without a list") : ""].filter(Boolean);
  return parts.length ? `${parts.join(" and ")} can use it at once.` : "";
}

/** Why the gateway does not save the key as it is, and whether it can all the same */
export const reasons: Record<string, { title: string; text: string; anyway?: boolean }> = {
  key_refused: { title: "The service does not take this key", text: "Look whether you pasted all of it, and whether it still works at the service." },
  address_not_allowed: { title: "The gateway does not go to this address", text: "It leads to the inside of the machine or its network card." },
  not_reachable: { title: "Nobody answers at this address", text: "Look at the address. Or the service is off right now.", anyway: true },
  service_error: { title: "The service has a problem right now", text: "It answers with an error. Try again in a few minutes.", anyway: true },
  list_refused: { title: "This key may not read the list of models", text: "It can still work. Keys with few rights do that.", anyway: true },
  wrong_format: { title: "The answer is not a list of models", text: "The address or the format can be wrong. Some services have no list.", anyway: true },
  cannot_check: { title: "This service can't be asked", text: "The first request shows whether the key works.", anyway: true },
};
export const refusals = Object.fromEntries(Object.entries(reasons).map(([code, r]) => [code, `${r.title}. ${r.text}`]));

export function CheckResult({ answer, anyway, onAnyway }: { answer: CheckAnswer; anyway: boolean; onAnyway: (on: boolean) => void }) {
  if (answer.ok) {
    return (
      <Note role="status">
        <Icon name="check" className="text-success" />
        <div>
          <p className="b">It answers</p>
          <p className="sec">
            {plural(answer.models?.length ?? 0, "model")} found{answer.ms ? `, after ${ms(answer.ms)}` : ""}.
          </p>
        </div>
      </Note>
    );
  }
  const why = reasons[answer.reason ?? ""] ?? { title: "The check did not go through", text: answer.message ?? "" };
  return (
    <Note tone={why.anyway ? "look" : "out"} title={why.title} role="alert">
      <p>{why.text}</p>
      {why.anyway && (
        <div className="mt-2">
          <Checkbox checked={anyway} onChange={onAnyway}>
            Save it all the same
          </Checkbox>
        </div>
      )}
    </Note>
  );
}
