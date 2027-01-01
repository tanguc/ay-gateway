import { type Account, leftOf, limitOf, runsOut } from "@/api/accounts";
import { part } from "@/api/client";
import type { KeyList } from "@/api/keys";
import type { Forecast, UsageGroup } from "@/api/usage";
import type { Tone } from "@/components/ui/status";
import { plural, span, type Times } from "@/lib/format";
import { keyEnd, labelOf, list, noName } from "@/lib/words";

export type Need = { id: string; tone: Tone; title: string; text: string; button: string; to: string; main?: boolean };

type Input = { accounts?: Account[]; keys?: KeyList; refused?: UsageGroup[]; forecasts?: Forecast[]; times: Times; now: Date };

const day = 24 * 3600_000;
export const accountPage = (id: string) => `/accounts/one?id=${part(id)}`;

/** What someone should look at, the worst first */
export function needsYou({ accounts = [], keys, refused = [], forecasts, times, now }: Input): Need[] {
  const out: Need[] = [];
  const refusedOf = (names: string[]) => refused.filter((g) => names.includes(g.consumer ?? "") && g.refused > 0);

  for (const a of accounts) {
    if (!a.enabled) continue;
    const users = a.used_by?.consumers ?? [];
    const uses = users.length ? `${list(users)} ${users.length === 1 ? "uses" : "use"} it.` : "";
    if (a.state === "needs_sign_in" || a.state === "plan_ended") {
      // keys with nothing else to go to
      const alone = users.filter((name) => accounts.filter((b) => b.used_by?.consumers.includes(name)).length === 1);
      const lost = refusedOf(alone).reduce((n, g) => n + g.refused, 0);
      const text = alone.length
        ? `${list(alone)} ${alone.length === 1 ? "has" : "have"} no other account${lost ? `, so ${plural(lost, "request was", "requests were")} refused today` : ""}.`
        : uses || "No key uses it.";
      if (a.state === "plan_ended") out.push({ id: `plan:${a.id}`, tone: "out", title: `Plan ended: ${a.name}`, text, button: "Look at it", to: accountPage(a.id) });
      else out.push({ id: `in:${a.id}`, tone: "out", title: `${a.name} is signed out`, text, button: "Sign in again", to: `${accountPage(a.id)}&signin`, main: true });
    } else if (a.state === "needs_verification") {
      out.push({ id: `verify:${a.id}`, tone: "out", title: `Google wants ${a.name} verified`, text: uses || "No key uses it.", button: "Look at it", to: accountPage(a.id) });
    } else if (a.state === "error") {
      out.push({ id: `err:${a.id}`, tone: "out", title: `${a.name} does not work`, text: uses, button: "Look at it", to: accountPage(a.id) });
    } else if (a.state === "limit_reached") {
      const again = times.until(a.until, now);
      out.push({ id: `low:${a.id}`, tone: "full", title: `${a.name} reached its limit`, text: `${again ? `It answers again ${again}. ` : ""}${uses}`.trim(), button: users.length ? "See its keys" : "Look at it", to: accountPage(a.id) });
    } else {
      const [five, week] = [leftOf(a, "5h"), leftOf(a, "week")];
      const [left, name, window] = week !== null && (five === null || week <= five) ? [week, "week", "week" as const] : [five, "5 hours", "5h" as const];
      if (left === null || left >= 10) continue;
      const resets = times.until(limitOf(a, window)?.resets_at, now);
      // the gateway says when, as long as it has seen enough requests
      const end = runsOut(a, forecasts, now);
      out.push({
        id: `low:${a.id}`,
        tone: "full",
        title: end ? `${a.name} runs out in ${span((end.at - now.getTime()) / 1000)}` : `${a.name} is running out`,
        text: `${Math.round(left)}% of its ${name} is left${resets ? `, and it resets ${resets}` : ""}. ${uses}`.trim(),
        button: users.length ? "See its keys" : "Look at it",
        to: accountPage(a.id),
      });
    }
  }

  for (const k of keys?.consumers ?? []) {
    const ends = k.rules?.expires_at ? Date.parse(k.rules.expires_at) : Number.NaN;
    if (k.state === "no_accounts") {
      out.push({ id: `none:${k.name}`, tone: "out", title: `${k.name} has no account`, text: "Every request is refused until you give it one.", button: "Look at it", to: `/keys/${part(k.name)}` });
    } else if (k.state === "active" && ends > now.getTime() && ends - now.getTime() < 7 * day) {
      out.push({ id: `end:${k.name}`, tone: "soon", title: `${k.name} expires on ${times.longDate(ends)}`, text: "It stops working on that day.", button: "Renew key", to: `/keys/${part(k.name)}?renew` });
    }
  }

  // the gateway's own key has to be without a name
  for (const k of keys?.unnamed_list ?? []) {
    if (k.first || k.fingerprint === keys?.gateway_key) continue;
    out.push({
      id: `open:${k.fingerprint}`,
      tone: "look",
      title: `${labelOf(k) === noName ? "A key without a name" : labelOf(k)} reaches all of ${k.scope || "main"}`,
      text: `Key ${keyEnd(k)} ${k.last_used_at ? `was used ${times.ago(k.last_used_at, now)}` : "was never used"}, and ${labelOf(k) === noName ? "nobody knows whose it is" : "nothing limits it"}.`,
      button: "Look at it",
      to: `/keys/${part(k.usage_name || `unnamed:${k.fingerprint}`)}`,
    });
  }
  const order: Tone[] = ["out", "full", "soon", "look"];
  return out.sort((a, b) => order.indexOf(a.tone) - order.indexOf(b.tone));
}
