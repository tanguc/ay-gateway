import { Icon } from "@/components/icon";
import { Button, IconButton } from "@/components/ui/button";
import { copyText } from "@/components/ui/copy";
import { DialogBody, DialogFoot, Sheet } from "@/components/ui/dialog";
import { Status } from "@/components/ui/status";
import { cn } from "@/lib/cn";
import { money, rate, times, tokens, useTimes } from "@/lib/format";
import type { Comparison, Offer } from "./data";
import { cost, sizeText } from "./list";
import { costOf, elsewhere, idOf, nameOf, noReread, sellerOf, stateOf } from "./logic";

const most = 6;

type Props = { offer: Offer; data: Comparison; size: string; onOpen: (o: Offer) => void; onClose: () => void };

/** One model at one seller: its prices, its names, and who else has it */
export function OfferSheet({ offer: o, data, size, onOpen, onClose }: Props) {
  const at = useTimes();
  const now = stateOf(o, at.moment);
  const seller = sellerOf(o);
  const usd = costOf(o);
  const others = elsewhere(data.offers, o).filter((one) => costOf(one) !== null);
  const names = [
    { name: o.model, what: "The name to ask for" },
    ...(o.other_names ?? []).map((name) => ({ name, what: "Works too" })),
    ...(o.seller_model === o.model || o.other_names?.includes(o.seller_model) ? [] : [{ name: o.seller_model, what: "Its id at the seller" }]),
  ];
  const part = (text = "0") => (Number(text) > 0 && Number(text) < 0.01 ? "under $0.01" : money(text));
  return (
    <Sheet
      title={<span className="[overflow-wrap:anywhere]">{nameOf(o)}</span>}
      sub={
        <>
          At {seller.name}
          {seller.host && `, ${seller.host}`}
          <span className="mt-1.5 flex flex-wrap gap-x-3.5 gap-y-1">
            <Status tone={now.tone}>{now.text}</Status>
            {!!o.context_tokens && <span>{tokens(o.context_tokens)} tokens of context</span>}
          </span>
        </>
      }
      onClose={onClose}
    >
      <DialogBody className="grow">
        <div>
          <p className="sec">
            Session cost for {size}: {sizeText(data.session)}.
          </p>
          <p className="text-[28px] leading-[34px] font-extrabold tracking-[-.03em]">{usd === null ? "No price known" : cost(o)}</p>
          {usd === null && <p className="sec">That does not mean it is free. The seller’s own page has the price.</p>}
          {usd !== null && !o.free && (
            <table className="t sum mt-1.5">
              <thead>
                <tr>
                  <th scope="col" className="!pl-0">Tokens</th>
                  <th scope="col" className="r">How many</th>
                  <th scope="col" className="r">For a million</th>
                  <th scope="col" className="r !pr-0">Costs</th>
                </tr>
              </thead>
              <tbody>
                {[
                  { name: "New", many: data.session.new, price: o.input, costs: o.session_parts?.new },
                  { name: noReread(o) ? "Re-read, as new" : "Re-read", many: data.session.reread, price: o.cache_read, costs: o.session_parts?.reread },
                  { name: "Written", many: data.session.written, price: o.output, costs: o.session_parts?.written },
                ].map((one) => (
                  <tr key={one.name}>
                    <th scope="row" className="!pl-0">{one.name}</th>
                    <td className="r num">{tokens(one.many)}</td>
                    <td className="r num">{rate(one.price)}</td>
                    <td className="r num b !pr-0">{part(one.costs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {usd !== null && noReread(o) && (
            <p className="sm warn mt-2 flex gap-1.5">
              <Icon name="open" size={14} className="mt-0.5 shrink-0" />
              This seller has no price for re-read text, so all of it counts as new. That makes long sessions dear.
            </p>
          )}
        </div>
        {usd !== null &&
          o.above?.map((one) => (
            <div key={one.prompt_tokens} className="fld">
              <span className="lb">In a prompt longer than {tokens(one.prompt_tokens)} tokens</span>
              <div className="note !flex-wrap justify-between">
                {[
                  { name: "New", price: one.input, below: o.input },
                  { name: "Re-read", price: one.cache_read, below: o.cache_read },
                  { name: "Written", price: one.output, below: o.output },
                ].map((p) => (
                  <div key={p.name}>
                    <p className="sm dim">{p.name}</p>
                    <p className="num b">{rate(p.price)}</p>
                    <p className="sm dim">{rate(p.below)} normally</p>
                  </div>
                ))}
              </div>
              <span className="sm sec">The session cost above doesn’t count this.</span>
            </div>
          ))}
        <div className="fld">
          <span className="lb">Names</span>
          <div className="note !flex-col !gap-2">
            {names.map((one) => (
              <div key={one.name} className="flex items-center gap-3">
                <div className="min-w-0 flex-[1_1_0]">
                  <p className="num b [overflow-wrap:anywhere]">{one.name}</p>
                  <p className="sm dim">{one.what}</p>
                </div>
                <IconButton icon="copy" label={`Copy ${one.name}`} variant="ghost" small onClick={() => void copyText(one.name)} />
              </div>
            ))}
          </div>
          {o.shared && (
            <span className="st sm !items-start !whitespace-normal">
              <Icon name="route" size={14} className="mt-0.5 shrink-0" />
              Requests for {o.other_names?.length ? "these names" : "this name"} can go to another seller. A prefix on the entry of {seller.name} in the config file gives this offer a name of its own.
            </span>
          )}
        </div>
        {usd !== null && (
          <div className="fld">
            <span className="lb">Where the price is from</span>
            <span className="sec">
              {o.source === "fetched"
                ? `From the seller’s own list, read at ${at.moment(o.fetched_at)}.`
                : o.source === "config"
                  ? "Typed into the config file, so it can be old. It wins over the seller’s own list."
                  : `From the gateway’s built-in list of ${at.date(data.built_in_date)}.`}
            </span>
          </div>
        )}
        {others.length > 0 && (
          <div className="fld">
            <span className="lb">The same model at other sellers</span>
            <div className="card !bg-background">
              {others.slice(0, most).map((one) => (
                <Other key={idOf(one)} offer={one} than={usd} onOpen={() => onOpen(one)} />
              ))}
            </div>
            {others.length > most && <span className="sm sec">The {most} cheapest of {others.length}. Search the name to see all.</span>}
          </div>
        )}
      </DialogBody>
      <DialogFoot>
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
        <Button variant="primary" onClick={() => void copyText(o.model)}>
          Copy the name
        </Button>
      </DialogFoot>
    </Sheet>
  );
}

function Other({ offer: o, than, onOpen }: { offer: Offer; than: number | null; onOpen: () => void }) {
  const at = useTimes();
  const now = stateOf(o, at.moment);
  const by = than && costOf(o) ? costOf(o)! / than : null;
  const status = <Status tone={now.tone}>{now.text}</Status>;
  return (
    <button type="button" className={cn("rowb go !px-3.5 !py-[9px]", o.state !== "active" && "na")} onClick={onOpen}>
      <span className="min-w-0 flex-[1_1_0]">
        <span className="b block [overflow-wrap:anywhere]">{sellerOf(o).name}</span>
        <span className="num dim nm">{o.model}</span>
        <span className="mo sm sec">{status}</span>
      </span>
      <span className="hm sm sec">{status}</span>
      <span className="w-24 shrink-0 text-right">
        <span className="num b block">{cost(o)}</span>
        <span className="sm dim">{by === null ? "" : Math.abs(by - 1) < 0.05 ? "The same" : by > 1 ? `${times(by)} as much` : `${Math.round((1 - by) * 100)}% less`}</span>
      </span>
    </button>
  );
}
