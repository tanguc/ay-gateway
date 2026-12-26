import { Dialog as Base } from "@base-ui/react/dialog";
import { type KeyboardEvent, useId, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useAccounts } from "@/api/accounts";
import { api, part } from "@/api/client";
import { useKeys } from "@/api/keys";
import { type Act, type Area, useCan, useMe } from "@/api/session";
import { Icon, type IconName } from "@/components/icon";
import { keyEnd, labelOf, provider } from "@/lib/words";
import { cn } from "@/lib/cn";
import { places } from "@/routes";
import { openAsk, searchOpen } from "./state";

type Entry = { text: string; note?: string; icon: IconName; to: string; run?: () => void };
type Group = { name: string; rows: Entry[] };

// what someone wants to do, with the right it takes
const deeds: { text: string; to: string; area: Area; act: Act }[] = [
  { text: "Make a new key", to: "/keys?new", area: "keys", act: "change" },
  { text: "Add an account", to: "/accounts?add", area: "accounts", act: "change" },
  { text: "Invite a person", to: "/access?invite", area: "people", act: "change" },
  { text: "Make a new pool", to: "/pools?new", area: "keys", act: "change" },
  { text: "Why can a key reach an account?", to: "/access?tab=keys", area: "keys", act: "see" },
  { text: "Who answers a request?", to: "/routing", area: "routing", act: "see" },
  { text: "Watch the usage live", to: "/usage/live", area: "usage", act: "see" },
  { text: "Look at the limits of the accounts", to: "/usage?tab=limits", area: "usage", act: "see" },
  { text: "Look at failed requests", to: "/logs", area: "logs", act: "see" },
  { text: "Restart the gateway", to: "/settings?restart", area: "settings", act: "change" },
];

/** Words match in any order, so "work claude" finds claude-work */
export function find(groups: Group[], text: string): Group[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return groups
    .map((g) => ({
      ...g,
      rows: g.rows.filter((r) => words.every((w) => `${r.text} ${r.note ?? ""}`.toLowerCase().includes(w))).slice(0, words.length ? 6 : 4),
    }))
    .filter((g) => g.rows.length);
}

export function Search() {
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const [, go] = useLocation();
  const can = useCan();
  const id = useId();
  const keys = useKeys(can("keys"));
  const accounts = useAccounts(can("accounts"));
  // the same question as the Pools page, so one answer serves both
  const pools = useQuery({ queryKey: ["pools"], queryFn: ({ signal }) => api.get<{ pools: { name: string; note?: string }[] }>("/pools", { signal }), enabled: can("keys") });
  const person = !!useMe()?.person;

  const all = useMemo<Group[]>(
    () => [
      {
        name: "Do",
        rows: [
          ...deeds.filter((d) => can(d.area, d.act)).map((d) => ({ ...d, icon: "right" as const })),
          ...(person ? [{ text: "Change your password", to: "/access/me", icon: "right" as const }] : []),
          ...(can("ask", "use") ? [{ text: "Ask AI", to: "ask", icon: "spark" as const, run: () => openAsk() }] : []),
        ],
      },
      {
        name: "Keys",
        rows: [
          ...(keys.data?.consumers ?? []).map((k) => ({ text: k.name, note: k.note, icon: "key" as const, to: `/keys/${part(k.name)}` })),
          ...(keys.data?.unnamed_list ?? []).map((k) => {
            const id = k.usage_name || `unnamed:${k.fingerprint}`;
            return { text: `${labelOf(k)} ${keyEnd(k)}`, note: k.first ? "The gateway's own key" : undefined, icon: "key" as const, to: `/keys/${part(id)}` };
          }),
        ],
      },
      {
        name: "Accounts",
        rows: (accounts.data ?? []).map((a) => ({ text: a.name, note: provider(a.provider), icon: "acct" as const, to: `/accounts/one?id=${part(a.id)}` })),
      },
      { name: "Pools", rows: (pools.data?.pools ?? []).map((p) => ({ text: p.name, note: p.note, icon: "pool" as const, to: `/pools/${part(p.name)}` })) },
      {
        name: "Go to",
        rows: places
          .filter((p) => !p.area.length || p.area.some((area) => can(area)))
          .map((p) => ({ text: p.title, icon: "right" as const, to: p.path })),
      },
    ],
    [keys.data, accounts.data, pools.data, person, can],
  );
  const groups = find(all, text);
  const flat = groups.flatMap((g) => g.rows);
  const close = () => searchOpen.set(false);
  const open = (one: Entry | undefined) => {
    if (!one) return;
    close();
    if (one.run) one.run();
    else go(one.to);
  };
  const onKey = (e: KeyboardEvent) => {
    const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (by && flat.length) {
      e.preventDefault();
      setAt((i) => (i + by + flat.length) % flat.length);
    }
    if (e.key === "Enter") {
      e.preventDefault();
      open(flat[at]);
    }
  };
  let i = -1;
  return (
    <Base.Root open onOpenChange={(on) => !on && close()}>
      <Base.Portal>
        <Base.Viewport className="scr pt-[90px] phone:pt-10">
          <Base.Popup className="dlg" style={{ width: 600 }} aria-label="Search">
            <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
              <Icon name="find" className="dim shrink-0" />
              <input
                className="inp border-0 bg-transparent p-0 outline-none"
                role="combobox"
                aria-expanded="true"
                aria-controls={`${id}-list`}
                aria-activedescendant={flat.length ? `${id}-${at}` : undefined}
                aria-label="Search"
                placeholder="A key, an account, or what you want to do"
                autoComplete="off"
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setAt(0);
                }}
                onKeyDown={onKey}
                autoFocus
              />
              <button type="button" className="kbd" onClick={close}>
                Esc
              </button>
            </div>
            <div className="flex max-h-[60dvh] flex-col overflow-y-auto p-2" role="listbox" id={`${id}-list`} aria-label="Results">
              {groups.map((g) => (
                <div key={g.name} role="group" aria-label={g.name}>
                  <div className="nl px-2.5 pt-2">{g.name}</div>
                  {g.rows.map((one) => {
                    i++;
                    const mine = i;
                    return (
                      <div
                        key={one.to}
                        id={`${id}-${mine}`}
                        role="option"
                        aria-selected={mine === at}
                        className={cn("nav h-[38px] cursor-pointer phone:h-11", mine === at && "bg-secondary")}
                        onMouseMove={() => setAt(mine)}
                        onClick={() => open(one)}
                      >
                        <Icon name={one.icon} />
                        <span className="min-w-0 grow truncate text-foreground">{one.text}</span>
                        <span className="sm dim shrink-0">{one.note}</span>
                      </div>
                    );
                  })}
                </div>
              ))}
              {!groups.length && <p className="sec px-2.5 py-3.5">Nothing found. Try a shorter word.</p>}
            </div>
          </Base.Popup>
        </Base.Viewport>
      </Base.Portal>
    </Base.Root>
  );
}
