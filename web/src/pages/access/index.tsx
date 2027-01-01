import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useSearch } from "wouter";
import { useCan, useMe } from "@/api/session";
import { Icon, type IconName } from "@/components/icon";
import { Button, TextButton } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs } from "@/components/ui/choice";
import { SkeletonRows } from "@/components/ui/skeleton";
import { Loaded, State } from "@/components/ui/states";
import { Tag } from "@/components/ui/status";
import { type Column, Table } from "@/components/ui/table";
import { plural, span, useNow, useTimes } from "@/lib/format";
import { api, part } from "@/api/client";
import { say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { useConfirmed } from "@/confirm";
import { toast } from "@/lib/toast";
import { Page } from "@/shell/page";
import { thumb } from "@/shell/state";
import type { Warm } from "@/routes";
import { ConnectComputer } from "./connect";
import { peopleQuery, rolesQuery, usePeople, useRoles } from "./data";
import { InviteDialog, NewLinkDialog } from "./invite";
import { LinkDialog, type Sent } from "./link";
import { Matrix } from "./matrix";
import { type Invite, lastSeen, mayDo, type People, type Someone, unnamedOf } from "./model";
import { PersonPanel } from "./person";
import { RemovedDialog } from "./removed";
import { RolesTab } from "./roles";
import "./access.css";

type Tab = "people" | "roles" | "keys";

type Box = { on: "invite" } | { on: "again"; invite: Invite } | { on: "link"; sent: Sent } | { on: "removed"; name: string; keys: string[] };

export const warm: Warm = (client, can) => {
  if (!can("people")) return;
  void client.prefetchQuery(peopleQuery);
  void client.prefetchQuery(rolesQuery);
};

export default function Access() {
  const can = useCan();
  const [path, go] = useLocation();
  const search = useSearch();
  const asked = new URLSearchParams(search);
  const people = usePeople(can("people"));
  const [box, setBox] = useState<Box | null>(null);

  const seePeople = can("people");
  const seeKeys = can("keys");
  const wanted = asked.get("tab");
  const tab: Tab = !seePeople || (wanted === "keys" && seeKeys) ? "keys" : wanted === "roles" ? "roles" : "people";
  const person = path === "/access/me" ? "me" : (asked.get("person") ?? "");
  const show = (next: Tab) => go(next === "people" ? "/access" : `/access?tab=${next}`);
  const closePerson = () => go(seePeople || seeKeys ? "/access" : "/", { replace: true });

  // from the search and other pages: /access?invite
  const invite = asked.has("invite") && can("people", "change");
  useEffect(() => {
    if (!invite) return;
    setBox({ on: "invite" });
    go("/access", { replace: true });
  }, [invite, go]);

  if (path === "/access/computer") return <ConnectComputer />;

  const ready = people.data?.state === "ready" || people.data?.state === "empty";
  const main = tab === "people" && can("people", "change") && ready && people.data!.people.length > 0 && (
    <Button variant="primary" icon="plus" onClick={() => setBox({ on: "invite" })}>
      Invite a person
    </Button>
  );

  return (
    <Page title="Access">
      {(seePeople || seeKeys) && (
        <>
          <div className="two !gap-3" role="group" aria-label="What to look at">
            {seePeople && <Pick on={tab !== "keys"} icon="person" title="People" text="Who may open this back office, and what they may do here" onPick={() => show("people")} />}
            {seeKeys && <Pick on={tab === "keys"} icon="key" title="Keys" text="What each app may reach through the gateway" onPick={() => show("keys")} />}
          </div>
          <Tabs
            label="Access"
            value={tab}
            items={
              tab === "keys"
                ? [{ value: "keys", label: "Who reaches what" }]
                : [
                    { value: "people", label: "People" },
                    { value: "roles", label: "Roles" },
                  ]
            }
            onChange={show}
          />
          {tab === "keys" && <Matrix />}
          {tab === "roles" && <RolesTab />}
          {tab === "people" && (
            <Loaded
              what="The people"
              query={people}
              loading={
                <Card>
                  <SkeletonRows />
                </Card>
              }
            >
              {(data) => <PeopleTab data={data} main={main} onOpen={(id) => go(`/access?person=${encodeURIComponent(id)}`)} onNewLink={(one) => setBox({ on: "again", invite: one })} />}
            </Loaded>
          )}
        </>
      )}
      {person && !box && (
        <PersonPanel
          key={person}
          id={person}
          onClose={closePerson}
          onSent={(sent) => {
            setBox({ on: "link", sent });
            closePerson();
          }}
          onRemoved={(name, keys) => {
            if (keys.length) setBox({ on: "removed", name, keys });
            else toast(`${name} is removed`);
            closePerson();
          }}
        />
      )}
      {box?.on === "invite" && <InviteDialog onClose={() => setBox(null)} onSent={(sent) => setBox({ on: "link", sent })} />}
      {box?.on === "again" && <NewLinkDialog invite={box.invite} onClose={() => setBox(null)} onSent={(sent) => setBox({ on: "link", sent })} />}
      {box?.on === "link" && <LinkDialog sent={box.sent} onClose={() => setBox(null)} />}
      {box?.on === "removed" && <RemovedDialog name={box.name} keys={box.keys} onClose={() => setBox(null)} />}
    </Page>
  );
}

function Pick({ on, icon, title, text, onPick }: { on: boolean; icon: IconName; title: string; text: string; onPick: () => void }) {
  return (
    <button type="button" className="pick" aria-pressed={on} onClick={onPick}>
      <span className="pi">
        <Icon name={icon} size={22} />
      </span>
      <span className="min-w-0">
        <span className="block text-[17px] leading-[23px] font-bold">{title}</span>
        <span className="sm block">{text}</span>
      </span>
    </button>
  );
}

type Line = { id: string; name: string; role: string; may: string; person?: Someone; invite?: Invite };

type TabProps = { data: People; main: ReactNode; onOpen: (id: string) => void; onNewLink: (invite: Invite) => void };

function PeopleTab({ data, main, onOpen, onNewLink }: TabProps) {
  const can = useCan();
  const me = useMe()?.person;
  const times = useTimes();
  const now = useNow();
  const roles = useRoles().data?.roles;
  const readAgain = useReadAgain();
  const cancelled = useConfirmed({ title: "Cancel this invite? Its link stops working.", button: "Cancel the invite" });
  if (data.state === "damaged") return <Damaged />;
  if (data.state === "off") {
    return (
      <Card>
        <State icon="person" title="This gateway keeps no people">
          Only the admin key opens the back office here.
        </State>
      </Card>
    );
  }
  const invites = data.invites.filter((one) => one.kind === "invite");
  if (!data.people.length) {
    return (
      <Card>
        <State icon="person" title="Nobody is here yet">
          Sign out, then sign in with the admin key once more. After that you make the first owner, with a password.
        </State>
      </Card>
    );
  }
  if (data.people.length === 1 && !invites.length && data.people[0]!.id === me?.id) return <Alone name={me.name} main={main} onOpen={() => onOpen(me.id)} />;

  const lines: Line[] = [
    ...data.people.map((person) => ({ id: person.id, name: person.name, role: person.role_name, may: mayDo(person, roles), person })),
    ...invites.map((invite) => ({ id: invite.id, name: invite.name, role: invite.role_name, may: "", invite })),
  ];
  const cancel = async (invite: Invite) => {
    if (cancelled.busy) return;
    try {
      if (!(await cancelled.run(() => api.post(`/invites/${part(invite.id)}/cancel`)))) return;
      toast(`The invite of ${invite.name} is cancelled`);
    } catch (e) {
      toast({ text: say(e), tone: "warn" });
    } finally {
      void readAgain("people", "history");
    }
  };
  const left = (invite: Invite) => {
    const seconds = (Date.parse(invite.expires) - now.getTime()) / 1000;
    if (seconds <= 0) return "Invited, but the link has ended";
    const days = Math.floor(seconds / 86_400);
    return `Invited, link good for ${days ? plural(days, "more day", "more days") : span(seconds)}`;
  };
  const columns: Column<Line>[] = [
    {
      id: "person",
      head: "Person",
      width: 26,
      sort: (one) => one.name,
      cell: ({ person, name }) => (
        <span className="[overflow-wrap:anywhere]">
          {person ? <TextButton onClick={() => onOpen(person.id)}>{name}</TextButton> : <span className="b">{name}</span>}
          {person?.id === me?.id && person && <span className="dim"> you</span>}
          {person?.state === "off" && <span className="sm dim block">Switched off</span>}
        </span>
      ),
    },
    { id: "role", head: "Role", width: 16, sort: (one) => one.role, cell: (one) => <Tag className="max-w-full">{one.role}</Tag> },
    {
      id: "may",
      head: "May do",
      width: 28,
      sort: (one) => one.invite ? left(one.invite) : one.may,
      wide: true,
      className: "sec",
      cell: ({ invite, may }) =>
        invite ? (
          <span className="st whitespace-normal text-foreground">
            <Icon name="mail" size={14} className="shrink-0 text-warning" />
            {left(invite)}
          </span>
        ) : (
          may
        ),
    },
    {
      id: "seen",
      head: "Last seen",
      width: 12,
      sort: (one) => Date.parse((one.person && lastSeen(one.person)) || "") || 0,
      wide: true,
      className: "sec",
      cell: ({ person }) => {
        const seen = person && lastSeen(person);
        return seen ? times.ago(seen, now) : person ? "not signed in" : "never";
      },
    },
    {
      id: "open",
      head: <span className="vh">Open</span>,
      width: 18,
      className: "text-right",
      cell: ({ person, invite, name }) =>
        person ? (
          <Button small variant="ghost" aria-label={`Open ${name}`} onClick={() => onOpen(person.id)}>
            Open
          </Button>
        ) : (
          can("people", "remove") && (
            <span className="inline-flex justify-end gap-1 phone:flex-wrap">
              {can("people", "change") && !unnamedOf(invite!) && (
                <Button small variant="ghost" aria-label={`New link for ${name}`} onClick={() => onNewLink(invite!)}>
                  New link
                </Button>
              )}
              <Button small variant="ghost" busy={cancelled.busy} aria-label={`Cancel the invite of ${name}`} onClick={() => void cancel(invite!)}>
                Cancel
              </Button>
            </span>
          )
        ),
    },
  ];
  return (
    <section className="card" aria-label="People">
      <div className="ch">
        <h2 className="!grow-0">{plural(data.people.length, "person", "people")}</h2>
        <span className="sec grow">{invites.length > 0 && `${invites.length} invited`}</span>
        <Main>{main}</Main>
      </div>
      <Table label="People" className="pt" rows={lines} rowKey={(one) => one.id} columns={columns} />
    </section>
  );
}

/** The main button: in the card, and above the tab bar on a phone */
function Main({ children }: { children: ReactNode }) {
  const slot = thumb.use();
  if (!children) return null;
  return (
    <>
      <span className="hm">{children}</span>
      {slot && createPortal(children, slot)}
    </>
  );
}

function Alone({ name, main, onOpen }: { name: string; main: ReactNode; onOpen: () => void }) {
  return (
    <section className="card pad flex flex-wrap items-center gap-6 !py-7" aria-label="People">
      <span className="flex size-14 items-center justify-center rounded-full bg-secondary text-[22px] font-extrabold" aria-hidden="true">
        {name.slice(0, 1).toUpperCase()}
      </span>
      <div className="flex-[1_1_320px]">
        <h2 className="text-[22px] leading-7 font-extrabold tracking-[-.02em]">Only you so far</h2>
        <p className="sec max-w-[560px]">You may do everything. Invite someone when you want help, and choose what they may do.</p>
        <TextButton className="mt-1" onClick={onOpen}>
          Your password and devices
        </TextButton>
      </div>
      <Main>{main}</Main>
    </section>
  );
}

/** The list of people can't be read. Only the admin key gets here */
function Damaged() {
  const readAgain = useReadAgain();
  const confirmed = useConfirmed({ title: "Start over with people?", button: "Start over" });
  const byKey = !useMe()?.person;
  const start = async () => {
    try {
      if (!(await confirmed.run(() => api.post("/people/start-over")))) return;
      toast("The damaged list is put aside");
      void readAgain();
    } catch (e) {
      toast({ text: say(e), tone: "warn" });
    }
  };
  return (
    <Card>
      <State
        icon="tri"
        tone="bad"
        title="The list of people can't be read"
        action={
          byKey && (
            <Button busy={confirmed.busy} onClick={start}>
              Start over
            </Button>
          )
        }
      >
        Its file on the gateway is damaged, so nobody can sign in with a password. Put a copy of the file back, or start over: the damaged file is kept, and you make the first owner again. Keys of apps keep working.
      </State>
    </Card>
  );
}
