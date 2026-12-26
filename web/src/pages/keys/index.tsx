import { useEffect, useMemo, useRef, useState } from "react";
import { Route, Switch, useLocation, useSearch } from "wouter";
import { useAccounts } from "@/api/accounts";
import { part } from "@/api/client";
import { isCode, say } from "@/api/errors";
import { resumeAllKeys, useGateway, useReadAgain } from "@/api/gateway";
import { useKeys } from "@/api/keys";
import { useCan, useNamesAccounts, useNoOwner } from "@/api/session";
import { useConfirmed } from "@/confirm";
import { Down } from "@/components/down";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Note } from "@/components/ui/note";
import { Skeleton } from "@/components/ui/skeleton";
import { Loaded, State } from "@/components/ui/states";
import { plural, useNow, useTimes } from "@/lib/format";
import { toast } from "@/lib/toast";
import { list, noName } from "@/lib/words";
import { Page, useLocked } from "@/shell/page";
import { AccessSheet, EditSheet, LimitsSheet, NameSheet } from "./access";
import { type Ask, KeyDetail, Mark, useRowData } from "./detail";
import { BulkPause, PauseDialog, RenewDialog, RevokeDialog, SeesDialog, usePause } from "./dialogs";
import { LabelDialog } from "./label";
import { type Bulk, Keys } from "./list";
import { choicesOf, nameless, type Row, rowsOf } from "./logic";
import { NewKey } from "./new";
import "./keys.css";

const sub = "One key for each app or person. A key only reaches the accounts you give it.";

export default function KeysPage() {
  return (
    <Switch>
      <Route path="/keys/:name">{({ name }) => <Detail key={name} id={plain(name)} />}</Route>
      <Route>
        <List />
      </Route>
    </Switch>
  );
}

/** wouter leaves an escaped colon as it is */
function plain(text: string) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function useChoices() {
  const can = useCan();
  const keys = useKeys();
  const accounts = useAccounts(can("accounts"));
  return useMemo(() => choicesOf(keys.data, accounts.data), [keys.data, accounts.data]);
}

/** Opens once for an address like /keys?new, then takes the word out of it */
function useAsked(word: string, ready: boolean, open: () => void) {
  const search = useSearch();
  const [where, go] = useLocation();
  const now = useRef(open);
  now.current = open;
  const asked = ready && new URLSearchParams(search).has(word);
  useEffect(() => {
    if (!asked) return;
    now.current();
    go(where, { replace: true });
  }, [asked, go, where]);
}

/** What holds for all keys, whatever each of them says */
function ForAll() {
  const keys = useKeys();
  const gateway = useGateway();
  const times = useTimes();
  const { limits } = keys.data ?? {};
  const paused = gateway.data?.paused;
  const can = useCan();
  const readAgain = useReadAgain();
  const confirmed = useConfirmed({ title: "Let all keys work again?", button: "Let them work" });
  const resume = async () => {
    if (confirmed.busy) return;
    try {
      if (await confirmed.run(resumeAllKeys)) toast("All keys work again");
    } catch (e) {
      if (!isCode(e, "not_paused")) toast({ text: say(e), tone: "warn" });
    } finally {
      void readAgain("gateway", "keys");
    }
  };
  return (
    <>
      {paused && (
        <Note
          onPage
          tone="paused"
          role="status"
          title="All keys are paused"
          action={
            can("keys", "change") && (
              <Button small busy={confirmed.busy} onClick={() => void resume()}>
                Let them work again
              </Button>
            )
          }
        >
          Every request is refused since {times.moment(paused.at)}
          {paused.by ? `, ${paused.by} paused them` : ""}. The state of each key below stays as it was.
        </Note>
      )}
      {limits === "unlimited" && (
        <Note onPage tone="out" role="alert" title="Every key reaches every account" action={<ButtonLink small to="/">See why</ButtonLink>}>
          The access rules don't run, so the accounts, models and limits below don't count right now.
        </Note>
      )}
      {(limits === "closed" || limits === "refused") && (
        <Note onPage tone="out" role="alert" title="Nobody gets in" action={<ButtonLink small to="/">See why</ButtonLink>}>
          The access rules don't run, so every request is refused.
        </Note>
      )}
    </>
  );
}

function List() {
  const can = useCan();
  const locked = useLocked();
  const readAgain = useReadAgain();
  const keys = useKeys();
  const accounts = useAccounts(can("accounts"));
  const named = useNamesAccounts();
  const choices = useChoices();
  const mayChange = can("keys", "change");
  const [making, setMaking] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [naming, setNaming] = useState<Row | null>(null);
  const [bulk, setBulk] = useState<{ what: Bulk; rows: Row[] } | null>(null);
  useAsked("new", mayChange && !locked, () => setMaking(true));

  const down = isCode(keys.error, "unreachable");
  const noOwner = useNoOwner();
  const start = (what: Bulk, names: string[]) => {
    if (locked) return;
    const all = keys.data ? rowsOf(keys.data, accounts.data, [], named).filter((r) => names.includes(r.id)) : [];
    // a key made outside of the back office changes only with its name typed, so one at a time
    const mine = noOwner ? all.filter((r) => !r.askAi) : all;
    if (mine.length < all.length) toast("The key Ask AI runs on is left out. Only an owner changes it.");
    const rows = mine.length > 1 ? mine.filter((r) => !r.key?.protected) : mine;
    const out = mine.length - rows.length;
    if (out) toast(`${plural(out, "key was", "keys were")} made outside of the back office and ${out === 1 ? "is" : "are"} left out. Change ${out === 1 ? "it" : "each"} on its own page.`);
    if (rows.length) setBulk({ what, rows });
  };
  const close = () => setBulk(null);
  // an empty list has the button in its middle, and a page has one orange button
  const none = !!keys.data && !rowsOf(keys.data, accounts.data).length;
  const add = mayChange && !down && !none && (
    <Button variant="primary" icon="plus" onClick={() => !locked && setMaking(true)}>
      New key
    </Button>
  );
  return (
    <>
      <Page title="Keys" sub={sub} main={add} locks={!down} banner={!down}>
        {down ? (
          <Down onRetry={() => void readAgain()} lastAnswer={keys.dataUpdatedAt} />
        ) : (
          <>
            <ForAll />
            {!!keys.data?.rules_without_pin?.length && (
              <Note onPage tone="look" role="status" title={`${plural(keys.data.rules_without_pin.length, "key has", "keys have")} rules but no accounts, so every request is refused`}>
                <span className="[overflow-wrap:anywhere]">{list(keys.data.rules_without_pin)}</span>. The config file has rules for {keys.data.rules_without_pin.length === 1 ? "this name" : "these names"} under access, and no pin that gives accounts. Add the pin there, or revoke the key by its name.
              </Note>
            )}
            <Keys picked={picked} onPick={setPicked} onBulk={start} onNew={mayChange ? () => !locked && setMaking(true) : undefined} onName={mayChange ? (row) => !locked && setNaming(row) : undefined} mayChange={mayChange} />
          </>
        )}
      </Page>
      {making && <NewKey list={keys.data} choices={choices} onClose={() => setMaking(false)} />}
      {naming && <LabelDialog of={nameless(naming)} onClose={() => setNaming(null)} />}
      {bulk?.what === "access" && <AccessSheet rows={bulk.rows} list={keys.data} choices={choices} onClose={close} onSaved={setPicked} />}
      {bulk?.what === "limits" && <LimitsSheet rows={bulk.rows} list={keys.data} onClose={close} onSaved={setPicked} />}
      {bulk?.what === "pause" && <BulkPause rows={bulk.rows} onClose={close} onDone={setPicked} />}
      {bulk?.what === "revoke" && <RevokeDialog rows={bulk.rows} onPause={() => setBulk({ ...bulk, what: "pause" })} onClose={close} onDone={setPicked} />}
    </>
  );
}

function Detail({ id }: { id: string }) {
  const can = useCan();
  const locked = useLocked();
  const now = useNow();
  const times = useTimes();
  const readAgain = useReadAgain();
  const [, go] = useLocation();
  const { keys, accounts, programs, named } = useRowData();
  const choices = useChoices();
  const [asking, setAsking] = useState<{ what: Ask; row: Row } | null>(null);
  const row = useMemo(() => (keys.data ? rowsOf(keys.data, accounts.data, programs.data?.apps, named).find((r) => r.id === id) : undefined), [keys.data, accounts.data, programs.data, id, named]);
  // the key Ask AI answers with is for owners
  const noOwner = useNoOwner();
  const ownersOnly = noOwner && !!row?.askAi;
  const mayChange = can("keys", "change") && !ownersOnly;
  // a key made or kept for one that sees all usage sees it too, so that is for owners
  const seesAll = noOwner && row?.sees === "all";
  const mayRenew = mayChange && !seesAll && !!row && (row.kind === "named" || (row.own && row.kind === "open"));
  const down = isCode(keys.error, "unreachable");
  useAsked("renew", mayRenew && !locked, () => row && setAsking({ what: "renew", row }));

  const ask = (what: Ask) => row && !locked && setAsking({ what, row });
  const close = () => setAsking(null);
  const back = { to: "/keys", label: "Keys" };
  const title = row?.name ?? (id.includes(":") ? noName : id);
  // the key as it was when the dialog opened, so an answer that comes later changes nothing in it
  const dialog = asking && (
    <>
      {(asking.what === "renew" || asking.what === "replace") && <RenewDialog row={asking.row} atOnce={asking.what === "replace"} onName={() => setAsking({ ...asking, what: "name" })} onClose={close} />}
      {asking.what === "pause" && <PauseDialog row={asking.row} onClose={close} />}
      {asking.what === "revoke" && <RevokeDialog rows={[asking.row]} onPause={asking.row.kind === "named" && asking.row.key?.state !== "paused" ? () => ask("pause") : undefined} onClose={close} onDone={() => go("/keys")} />}
      {(asking.what === "access" || asking.what === "same") && <AccessSheet rows={[asking.row]} list={keys.data} choices={choices} asSame={asking.what === "same"} onClose={close} />}
      {asking.what === "edit" && <EditSheet row={asking.row} list={keys.data} onClose={close} />}
      {asking.what === "sees" && <SeesDialog row={asking.row} onClose={close} />}
      {asking.what === "label" && <LabelDialog of={nameless(asking.row)} onClose={close} />}
      {asking.what === "name" && <NameSheet row={asking.row} list={keys.data} choices={choices} onClose={close} onNamed={(name) => go(`/keys/${part(name)}${asking.row.own ? "?renew" : ""}`)} />}
    </>
  );

  let page;
  if (down) {
    page = (
      <Page title={title} back={back} sub="Not connected" banner={false}>
        <Down onRetry={() => void readAgain()} lastAnswer={keys.dataUpdatedAt} />
      </Page>
    );
  } else if (!row) {
    page = (
      <Page title={title} back={back}>
        <Card label="Key">
          <Loaded what="The key" query={keys} loading={<div className="pad flex flex-col gap-3"><Skeleton height={160} /><Skeleton height={240} /></div>}>
            {() => (
              <State icon="key" title="There is no such key" action={<ButtonLink to="/keys">Show all keys</ButtonLink>}>
                It was revoked or got another name. Its usage stays in Usage.
              </State>
            )}
          </Loaded>
        </Card>
      </Page>
    );
  } else {
    page = (
      <Page
        title={title}
        back={back}
        locks
        mark={<Mark row={row} />}
        sub={
          <>
            <span className="num text-[13px]">{row.shown}</span>, {row.lastUsed ? `last used ${times.ago(row.lastUsed, now)}` : "never used"}
          </>
        }
        main={mayChange && row.kind !== "group" && <Actions row={row} mayRenew={mayRenew} locked={locked} onAsk={ask} />}
      >
        <ForAll />
        {row.askAi && (
          <Note onPage tone="look" title="Ask AI runs on it" role="status">
            {ownersOnly ? "Only an owner changes this key, renews it or revokes it." : "Ask AI answers with this key. A change here changes what Ask AI can reach."}
          </Note>
        )}
        {seesAll && mayChange && (
          <Note onPage tone="look" title="This key sees all usage" role="status">
            So only an owner renews it, ends the overlap of a renewal or gives it a name: a key made or kept for it sees everything too. You can still pause it, change its accounts and revoke it.
          </Note>
        )}
        <KeyDetail row={row} list={keys.data!} onAsk={ask} mayChange={mayChange} mayKey={!seesAll} locked={locked} />
      </Page>
    );
  }
  return (
    <>
      {page}
      {dialog}
    </>
  );
}

function Actions({ row, mayRenew, locked, onAsk }: { row: Row; mayRenew: boolean; locked: boolean; onAsk: (what: Ask) => void }) {
  const can = useCan();
  const pause = usePause(row);
  // a key of a template can be paused too, only its accounts, models and limits are fixed
  const named = row.kind === "named" && !row.own;
  return (
    <>
      {mayRenew && (
        <Button variant="primary" icon="renew" className="phone:order-3" onClick={() => onAsk("renew")}>
          Renew key
        </Button>
      )}
      {named &&
        (row.key?.state === "paused" ? (
          <Button className="phone:order-2" busy={pause.busy} onClick={() => !locked && void pause.set(false)}>
            Start again
          </Button>
        ) : (
          <Button icon="pause" className="phone:order-2" onClick={() => onAsk("pause")}>
            Pause
          </Button>
        ))}
      {!row.own && can("keys", "remove") && (
        <Button variant="danger" className="phone:order-1" onClick={() => onAsk("revoke")}>
          Revoke
        </Button>
      )}
    </>
  );
}
