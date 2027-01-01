import { type CSSProperties, useState } from "react";
import { Button, TextButton } from "@/components/ui/button";
import { Icon } from "@/components/icon";
import { Status, Tag } from "@/components/ui/status";
import { PhoneSort, type SortColumn, SortHead, sortRows } from "@/components/ui/table";
import { cn } from "@/lib/cn";
import { count, money, plural, rate, times, tokens, useTimes } from "@/lib/format";
import type { Comparison, Offer, Size } from "./data";
import { costOf, nameOf, noReread, type Scale, scaleOf, sellerOf, stateOf } from "./logic";

const most = 50;

export const sizeText = (size: Size) => `${tokens(size.new)} new, ${tokens(size.reread)} re-read, ${tokens(size.written)} written`;
/** A cost of a session: never $0.00 for what does cost something */
export const cost = (o: Offer) => {
  const usd = costOf(o);
  if (usd === null) return "";
  return o.free ? "Free" : usd > 0 && usd < 0.01 ? "under $0.01" : money(usd);
};

type Props = { offers: Offer[]; data: Comparison; size: string; onOpen: (o: Offer) => void };

export function Offers({ offers, data, size, onOpen }: Props) {
  const at = useTimes();
  const [whole, setWhole] = useState(false);
  const [by, setBy] = useState({ id: "", back: false });
  const off = data.price_lists === false;
  const [unknown, setUnknown] = useState(!off);
  const priced = offers.filter((o) => costOf(o) !== null);
  const rest = offers.filter((o) => costOf(o) === null);
  const scale = scaleOf(priced);
  const best = priced.length > 1 ? priced.find((o) => o.state === "active") : undefined;
  const columns: SortColumn<Offer>[] = [
    { id: "model", head: "Model", width: 26, sort: nameOf },
    { id: "seller", head: "Seller", width: 15, sort: (o) => sellerOf(o).name },
    { id: "cost", head: scale.many ? `Session cost, and times ${money(scale.least)}` : "Session cost", width: 21, sort: (o) => costOf(o) ?? -1 },
    { id: "new", head: "New", width: 7, right: true, sort: (o) => o.free ? 0 : Number(o.input ?? -1) },
    { id: "read", head: "Re-read", width: 9, right: true, sort: (o) => o.free ? 0 : noReread(o) ? -1 : Number(o.cache_read ?? -1) },
    { id: "written", head: "Written", width: 7, right: true, sort: (o) => o.free ? 0 : Number(o.output ?? -1) },
    { id: "now", head: "Now", sort: (o) => stateOf(o, at.moment).text },
  ];
  const sort = columns.find((c) => c.id === by.id)?.sort;
  const all = [...sortRows(priced, sort, by.back), ...(unknown ? sortRows(rest, sort, by.back) : [])];
  const shown = whole ? all : all.slice(0, most);
  const first = shown.findIndex((o) => costOf(o) === null);
  const read = offers.flatMap((o) => o.fetched_at ?? []).sort().at(-1);
  const say = (o: Offer) => remarks(o, at.date(data.built_in_date));
  const divider = "No known price, so these can’t be compared";
  return (
    <section className="card" aria-label="Offers">
      <div className="ch !flex-wrap !gap-x-3 !gap-y-0.5">
        <h2 className="!grow-0">{off ? `${count(priced.length)} of ${plural(offers.length, "offer")} ${priced.length === 1 ? "has" : "have"} a price` : plural(offers.length, "offer")}</h2>
        <span className="sec flex-[1_1_260px]">
          Session cost for {size}: {sizeText(data.session)}.
        </span>
        <span className="sm dim">{off ? "Daily lists are off" : read ? `Lists read at ${at.moment(read)}` : "No list read yet"}</span>
      </div>
      <table className="t t2 offt hm !table-fixed" aria-label="Offers">
        <thead>
          <tr>
            {columns.map((c) => <SortHead key={c.id} rows={all} column={c} by={by} onChange={setBy} />)}
          </tr>
        </thead>
        <tbody>
          {shown.map((o, i) => [
            i === first && (
              <tr key="cut" className="cut0">
                <td colSpan={7} className="sm sec">{divider}</td>
              </tr>
            ),
            <Row key={i} offer={o} scale={scale} best={o === best} remarks={say(o)} onOpen={() => onOpen(o)} />,
          ])}
        </tbody>
      </table>
      <PhoneSort rows={all} columns={columns} by={by} onChange={setBy} />
      <div className="mo">
        {shown.map((o, i) => [
          i === first && <p key="cut" className="sm sec border-t border-border bg-background px-card py-2.5">{divider}</p>,
          <PhoneRow key={i} offer={o} scale={scale} best={o === best} remarks={say(o)} onOpen={() => onOpen(o)} />,
        ])}
      </div>
      {all.length > shown.length && (
        <div className="border-t border-border px-card py-3">
          <Button small onClick={() => setWhole(true)}>Show all {count(all.length)}</Button>
        </div>
      )}
      {!unknown && rest.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 border-t border-border px-card py-3">
          <span className="sec flex-[1_1_200px]">{plural(rest.length, "more offer has", "more offers have")} no known price.</span>
          <Button small onClick={() => setUnknown(true)}>Show {rest.length === 1 ? "it" : "them"}</Button>
        </div>
      )}
      <p className="sm sec border-t border-border px-card py-3">
        {scale.cut && `A cut bar goes on past ${money(scale.top)}. `}New, re-read and written are USD for a million tokens. All are list prices, also for accounts on a plan.
      </p>
    </section>
  );
}

function remarks(o: Offer, builtIn: string) {
  const known = costOf(o) !== null;
  return [
    known && o.above?.[0] && `Other prices above ${tokens(o.above[0].prompt_tokens)}`,
    o.shared && "Its name can go to another seller",
    known && o.source === "config" && "Typed by hand",
    known && o.source === "built-in" && `Built-in price of ${builtIn}`,
  ].filter((one) => !!one) as string[];
}

type RowProps = { offer: Offer; scale: Scale; best: boolean; remarks: string[]; onOpen: () => void };

function Bar({ cost, scale }: { cost: number; scale: Scale }) {
  const style: CSSProperties = { width: `${Math.min(100, (cost / scale.top) * 100).toFixed(1)}%` };
  return (
    <span className={cn("pm", cost > scale.top * 1.001 && "cut")} aria-hidden="true">
      <i style={style} />
    </span>
  );
}

function Notes({ offer, remarks }: { offer: Offer; remarks: string[] }) {
  return (
    <>
      {noReread(offer) && (
        <span className="sm st warn !whitespace-normal">
          <Icon name="open" size={14} />
          No re-read price, all counts as new
        </span>
      )}
      {remarks.length > 0 && (
        <span className="sm dim fl">
          {remarks.map((one) => (
            <span key={one}>{one}</span>
          ))}
        </span>
      )}
    </>
  );
}

function Row({ offer: o, scale, best, remarks, onOpen }: RowProps) {
  const at = useTimes();
  const seller = sellerOf(o);
  const usd = costOf(o);
  const now = stateOf(o, at.moment);
  const price = (one: string | undefined) => (usd === null ? "" : o.free ? "Free" : rate(one));
  return (
    <tr className={o.state === "active" ? undefined : "na"}>
      <th scope="row">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <TextButton className="text-left [overflow-wrap:anywhere]" onClick={onOpen}>{nameOf(o)}</TextButton>
          {best && <Tag>Cheapest that works</Tag>}
        </span>
        {nameOf(o) !== o.model && <span className="num dim nm">{o.model}</span>}
        <Notes offer={o} remarks={remarks} />
      </th>
      <td>
        {seller.name}
        {seller.host && (
          <>
            <br />
            <span className="sm dim">{seller.host}</span>
          </>
        )}
      </td>
      <td>
        {usd === null ? (
          <span className="dim">No price known</span>
        ) : (
          <span className="pc">
            <span className="v">{cost(o)}</span>
            <span className="num dim">{usd > 0 && times(usd / scale.least)}</span>
            {usd > 0 && <Bar cost={usd} scale={scale} />}
          </span>
        )}
      </td>
      <td className="r num w3">{price(o.input)}</td>
      <td className="r num w3">{usd !== null && noReread(o) ? <span className="warn">none</span> : price(o.cache_read)}</td>
      <td className="r num w3">{price(o.output)}</td>
      <td>
        <Status tone={now.tone}>{now.text}</Status>
      </td>
    </tr>
  );
}

function PhoneRow({ offer: o, scale, best, remarks, onOpen }: RowProps) {
  const at = useTimes();
  const usd = costOf(o);
  const now = stateOf(o, at.moment);
  return (
    <button type="button" className={cn("rowb go offr", o.state !== "active" && "na")} onClick={onOpen}>
      <span className="l">
        <span className="b text-[15px]">{nameOf(o)}</span>
        {usd === null ? <span className="sm dim shrink-0">No price known</span> : <span className="num b text-[15px]">{cost(o)}</span>}
      </span>
      <span className="l sm">
        <span className="sec">{sellerOf(o).name}</span>
        <span className="num dim">{!!usd && times(usd / scale.least)}</span>
      </span>
      {!!usd && <Bar cost={usd} scale={scale} />}
      <span className="l sm">
        <span className="sec">
          <Status tone={now.tone}>{now.text}</Status>
        </span>
        {best && <Tag>Cheapest that works</Tag>}
      </span>
      <Notes offer={o} remarks={remarks} />
    </button>
  );
}
