import { useSearchParams } from "wouter";
import { useCan, useNoOwner } from "@/api/session";
import { Button, ButtonLink } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { Input, Select } from "@/components/ui/field";
import { Icon } from "@/components/icon";
import { Empty, Loaded } from "@/components/ui/states";
import { count, plural } from "@/lib/format";
import type { Warm } from "@/routes";
import { Page } from "@/shell/page";
import { type Offer, type Comparison, pricesQuery, usePrices } from "./data";
import { Offers } from "./list";
import { idOf, otherWords, pick, sellerOf, sizeOf, sizes } from "./logic";
import { OfferSheet } from "./offer";
import { SizeDialog, sizeNames } from "./size";
import "./prices.css";

export const warm: Warm = (client, can) => void (can("usage") && client.prefetchQuery(pricesQuery(sizes.day)));

export default function PricesPage() {
  const [query, setQuery] = useSearchParams();
  const change = (patch: Record<string, string>) =>
    setQuery(
      (now) => {
        const next = new URLSearchParams(now);
        for (const [name, value] of Object.entries(patch)) value ? next.set(name, value) : next.delete(name);
        return next;
      },
      { replace: true },
    );
  const words = query.get("q") ?? "";
  const seller = query.get("seller") ?? "";
  const only = query.get("only") === "1";
  const { ready, size } = sizeOf(query.get("size"));
  const prices = usePrices(size);
  const offers = prices.data?.offers ?? [];
  const sellers = [...new Set(offers.map((o) => sellerOf(o).name))].sort((a, b) => a.localeCompare(b));
  const found = pick(offers, { words, seller, only: false });
  const away = found.filter((o) => o.state !== "active").length;
  const opened = query.get("offer");
  const open = opened ? offers.find((o) => idOf(o) === opened) : undefined;

  return (
    <Page title="Prices" sub="Who sells a model for the least, and what a session costs there.">
      {prices.data?.price_lists === false && <ListsOff />}
      <div className="flt">
        <label className="q">
          <span className="vh">Search a model</span>
          <Input type="search" placeholder="A model or words, like coder abliterated" value={words} onChange={(e) => change({ q: e.target.value })} />
        </label>
        <label>
          <span className="vh">Seller</span>
          <Select
            label="Seller"
            value={seller}
            options={[{ value: "", label: "Every seller" }, ...(seller && !sellers.includes(seller) ? [seller, ...sellers] : sellers).map((name) => ({ value: name, label: name }))]}
            onChange={(to) => change({ seller: to })}
          />
        </label>
        <Button aria-haspopup="dialog" onClick={() => change({ pick: "size" })}>
          Session: {sizeNames[ready].title}
          <Icon name="down" size={12} />
        </Button>
        <Checkbox checked={only} onChange={(on) => change({ only: on ? "1" : "" })}>
          {away ? `Hide ${count(away)} that can’t answer now` : "Hide what can’t answer now"}
        </Checkbox>
      </div>
      <Loaded what="The prices" query={prices}>
        {(data) =>
          data.offers.length ? (
            <Found data={data} words={words} seller={seller} only={only} away={away} found={found} size={sizeNames[ready].inText} change={change} />
          ) : (
            <section className="card">
              <Empty icon="price" title="Nothing to compare yet">
                Offers come with the first account.
              </Empty>
            </section>
          )
        }
      </Loaded>
      {query.get("pick") === "size" && <SizeDialog ready={ready} size={size} onPick={(to) => change({ size: to, pick: "" })} onClose={() => change({ pick: "" })} />}
      {open && prices.data && (
        <OfferSheet key={idOf(open)} offer={open} data={prices.data} size={sizeNames[ready].inText} onOpen={(o) => change({ offer: idOf(o) })} onClose={() => change({ offer: "" })} />
      )}
    </Page>
  );
}

type FoundProps = { data: Comparison; words: string; seller: string; only: boolean; away: number; found: Offer[]; size: string; change: (patch: Record<string, string>) => void };

function Found({ data, words, seller, only, away, found, size, change }: FoundProps) {
  const shown = only ? found.filter((o) => o.state === "active") : found;
  if (shown.length) return <Offers key={`${words} ${seller} ${only}`} offers={shown} data={data} size={size} onOpen={(o) => change({ offer: idOf(o) })} />;
  const other = found.length ? null : otherWords(data.offers, words);
  return (
    <section className="card pad !py-9" aria-label="Offers">
      <h2 className="[overflow-wrap:anywhere]">{words ? `No offer matches “${words}”` : "No offer here"}</h2>
      <p className="sec mt-1 mb-3.5">
        {other
          ? `Sellers name it in different ways, not always “${other.word}”. These words find something:`
          : only && away
            ? `${plural(away, "offer is", "offers are")} hidden, because ${away === 1 ? "it" : "they"} can’t answer now.`
            : "Try a shorter word, a part of the model name, or another seller."}
      </p>
      {other && (
        <div className="mb-3.5 flex flex-wrap gap-2">
          {other.found.map((one) => (
            <Button key={one.words} onClick={() => change({ q: one.words, seller: "", only: "" })}>
              {one.words}
              <span className="sm dim font-normal">{plural(one.count, "offer")}</span>
            </Button>
          ))}
        </div>
      )}
      <Button variant="ghost" className="-ml-[13px]" onClick={() => change({ q: "", seller: "", only: "" })}>
        {words ? "Clear the search" : "Clear the filters"}
      </Button>
    </section>
  );
}

function ListsOff() {
  const can = useCan();
  const noOwner = useNoOwner();
  const mine = can("settings", "change") && !noOwner;
  return (
    <section className="note flex-wrap items-center !px-5 !py-4" aria-label="Daily price lists are off">
      <Icon name="open" size={16} className="warn" />
      <div className="flex-[1_1_320px]">
        <h2>Daily price lists are switched off</h2>
        <p className="sec mt-0.5">The gateway asks no seller for prices. It knows only those in the config file and in its own built-in list.</p>
        <p className="mt-1.5">
          {mine ? "Switch on " : "An owner can switch on "}
          <span className="b">Read price lists every day</span> under Settings, Logs and privacy.
        </p>
      </div>
      {mine && (
        <ButtonLink variant="primary" to="/settings#logs">
          Open Settings
        </ButtonLink>
      )}
    </section>
  );
}
