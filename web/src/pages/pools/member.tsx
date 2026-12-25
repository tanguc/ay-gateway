import type { ReactNode } from "react";
import { leftOf } from "@/api/accounts";
import { part } from "@/api/client";
import { TextLink } from "@/components/ui/button";
import { Left } from "@/components/ui/limit";
import { cn } from "@/lib/cn";
import type { Order } from "./api";
import { type Member, whyNoWeek } from "./logic";

export function MemberRow({ m, i, order, link, children }: { m: Member; i: number; order: Order; link?: boolean; children?: ReactNode }) {
  const why = whyNoWeek(m);
  return (
    <li className="mb">
      <span className={cn("ord num", order === "fill-first" && i === 0 && "go", order === "in-turn" && "tn", order === "by-share" && "sh")} aria-hidden={order === "in-turn" || undefined}>
        {order === "fill-first" ? i + 1 : order === "by-share" ? `${m.share ?? 0}%` : ""}
      </span>
      <div className="min-w-0 flex-[1_1_130px] py-1.5 [overflow-wrap:anywhere]">
        {link && m.account ? (
          <TextLink to={`/accounts/one?id=${part(m.account.id)}`} className="b whitespace-normal">
            {m.name}
          </TextLink>
        ) : (
          <span className="b">{m.name}</span>
        )}
        <br />
        <span className="sm dim">{m.kind}</span>
      </div>
      <div className="min-w-0 flex-[0_1_140px]">
        {why ? (
          <span className={cn("sm", why.bad ? "bad" : "dim")}>{why.text}</span>
        ) : (
          <Left left={leftOf(m.account!, "week")}>
            left<span className="wl"> of the week</span>
          </Left>
        )}
      </div>
      {children}
    </li>
  );
}
