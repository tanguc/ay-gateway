import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { type Account, type Names, namesOf } from "@/api/accounts";
import { api, often, part } from "@/api/client";
import type { Key } from "@/api/keys";
import { count, plural, tokens } from "@/lib/format";
import { reason } from "@/lib/reasons";
import { keyName, list, provider } from "@/lib/words";

// GET /logs/requests: failed and refused requests, newest first, without any text of them

export type Fault = { kind: string; status?: number; code?: string };
export type Try = { account: string; provider: string; model?: string; started: string; duration_ms: number; error?: Fault };
export type Entry = {
  request_id?: string;
  /** the start, or the last one of equal refusals */
  time: string;
  first_time?: string;
  count?: number;
  consumer: string;
  model: string;
  stream: boolean;
  result: "failed" | "worked" | "canceled" | "refused";
  duration_ms: number;
  error?: Fault;
  tries: Try[];
  tries_left_out?: number;
  /** it is kept with its text */
  has_text?: boolean;
};

type RequestPage = { requests: Entry[] | null; total: number; next?: string; kept: number; keeps_text: boolean };
export type Filter = { what: "all" | "failed" | "refused"; key: string; account: string };

// answered in the end is not a failure, Usage counts those
const results = { all: ["failed", "canceled", "refused"], failed: ["failed", "canceled"], refused: ["refused"] };

export function useRequests({ what, key, account }: Filter) {
  return useInfiniteQuery({
    queryKey: ["logs", "requests", what, key, account],
    queryFn: ({ signal, pageParam }) =>
      api.get<RequestPage>("/logs/requests", { query: { result: results[what], consumer: key, account, limit: 50, before: pageParam }, signal }),
    initialPageParam: "",
    getNextPageParam: (last) => last.next || undefined,
    // a new failure moves the pages, so a row can come twice
    select: ({ pages }) => ({ ...pages.at(-1)!, rows: [...new Map(pages.flatMap((page) => page.requests ?? []).map((one) => [idOf(one), one])).values()] }),
    refetchInterval: often,
  });
}

/** One request from a link, when the list does not have it */
export function useOneRequest(id: string, enabled: boolean) {
  return useQuery({
    queryKey: ["logs", "one", id],
    // the gateway's messages have the last 8 characters of an id, and the gateway takes both
    queryFn: ({ signal }) => api.get<{ requests: Entry[] | null }>("/logs/requests", { query: { request_id: id }, signal }).then((all) => all.requests?.[0] ?? null),
    enabled,
  });
}

export type Level = "info" | "warning" | "error";
/** time is the local one of the gateway, without a zone */
export type Message = { id: string; time: string; level: Level; request?: string; source?: string; text: string };

export function useMessages(level: Level) {
  return useInfiniteQuery({
    queryKey: ["logs", "messages", level],
    queryFn: ({ signal, pageParam }) => api.get<{ messages: Omit<Message, "id">[] | null; next?: string; to_file: boolean }>("/logs/messages", { query: { level, limit: 100, before: pageParam }, signal }),
    initialPageParam: "",
    getNextPageParam: (last) => last.next || undefined,
    select: ({ pages }) => ({ to_file: pages[0]!.to_file, rows: named(pages.flatMap((page) => page.messages ?? [])) }),
    refetchInterval: often,
  });
}

/** The same line can be there twice. Counted from the oldest, so a new line changes no name */
function named(rows: Omit<Message, "id">[]): Message[] {
  const seen = new Map<string, number>();
  return rows.reduceRight<Message[]>((all, one) => {
    const line = `${one.time} ${one.request ?? ""} ${one.text}`;
    const n = (seen.get(line) ?? 0) + 1;
    seen.set(line, n);
    all.push({ ...one, id: `${n} ${line}` });
    return all;
  }, []).reverse();
}

/** One name for a row. Refusals have no id, equal ones share a row */
export const idOf = (one: Entry) => one.request_id || ["refused", one.consumer, one.error?.kind, one.error?.code, one.model].join(" ");

// words

/** Why, in two or three words */
export function why(one: Entry): string {
  if (one.result === "canceled") return "Cut off";
  if (one.result === "worked") return "Answered";
  return reason(one.error?.kind, one.error?.code);
}

export const isLimit = (one: Entry) => /_(limit|per_minute)_reached$/.test(one.error?.code ?? "") || one.error?.kind === "limit_reached";

/** What one try came to, for the list of steps */
const steps: Record<string, string> = {
  limit_reached: "It is at its limit",
  rate_limited: "Asked to slow down",
  sign_in: "Signed out",
  needs_verification: "Google wants the account verified",
  plan_ended: "Its plan has ended",
  payment: "Asked for a payment",
  forbidden: "Did not allow it",
  timeout: "Gave no answer in time",
  overloaded: "Too busy",
  server_error: "Fault at the provider",
  network: "Could not be reached",
  invalid_request: "Did not accept the request",
};

export { type Names, namesOf };

export type Step = { title: string; text: string; tone: "start" | "bad" | "ok" | "end"; at?: number };

const waited = (ms: number) => (ms < 950 ? "at once" : `after ${count(Math.round(ms / 1000))} s`);

/** What happened, in order. `at` is in milliseconds since the start */
export function stepsOf(one: Entry, name: Names): Step[] {
  const key = keyName(one.consumer);
  if (one.result === "refused") {
    return [
      { title: key, text: one.error?.kind === "key_rule" ? why(one) : "Key checked", tone: one.error?.kind === "key_rule" ? "bad" : "start" },
      { title: "Refused by the gateway", text: one.error?.kind === "no_account" ? "No account could take it" : "No account was asked", tone: "end" },
    ];
  }
  const start = Date.parse(one.time);
  const out: Step[] = [{ title: key, text: "Key checked", tone: "start", at: 0 }];
  one.tries.forEach((t, i) => {
    const end = Date.parse(t.started) + t.duration_ms;
    const next = one.tries[i + 1];
    const text = t.error ? (Object.hasOwn(steps, t.error.kind) ? steps[t.error.kind]! : "Did not work") : one.result === "canceled" ? "Started to answer" : "Answered";
    const model = t.model && t.model !== one.model ? `, with ${t.model}` : "";
    const again = next && t.error ? `, ${!t.account ? "tried once more" : next.account === t.account ? "tried again" : "went on"} ${waited(Date.parse(next.started) - end)}` : "";
    out.push({ title: name(t.account), text: text + model + again, tone: t.error ? "bad" : "ok", at: Math.max(0, end - start) });
  });
  if (one.tries_left_out) out.push({ title: plural(one.tries_left_out, "more try", "more tries"), text: "Only the first ones are kept", tone: "end" });
  out.push(
    one.result === "canceled"
      ? { title: "Cut off", text: "The app closed the connection", tone: "end", at: one.duration_ms }
      : { title: "Failed", text: "The app got the error", tone: "end", at: one.duration_ms },
  );
  return out;
}

export type Told = { text: string; fix?: { text: string; to: string } };

const accountPage = (id: string) => `/accounts/one?id=${part(id)}`;

/** The reason in a sentence or two, and where to do something about it */
export function tell(one: Entry, name: Names, key: Key | undefined, accounts: Account[] = []): Told {
  const who = keyName(one.consumer);
  const model = one.model || "this model";
  const open = key && { text: `Open ${key.name}`, to: `/keys/${part(key.name)}` };
  const of = (id: string | undefined) => accounts.find((a) => id !== undefined && (a.id === id || a.account_ids.includes(id)));
  const code = one.error?.code ?? "";

  if (one.result === "refused") {
    switch (code) {
      case "daily_token_limit_reached":
      case "monthly_token_limit_reached": {
        const daily = code.startsWith("daily");
        const limit = daily ? key?.rules?.tokens_per_day : key?.rules?.tokens_per_month;
        return {
          text: `${who} has used ${limit ? `the ${tokens(limit)} tokens` : "all tokens"} it may use in a ${daily ? "day" : "month"}. It starts again ${daily ? "the next day" : "on the first of the month"}, or when somebody raises the limit.`,
          fix: open,
        };
      }
      case "requests_per_minute_reached": {
        const most = key?.rules?.requests_per_minute;
        return { text: `${who} sent more requests than it may in a minute${most ? `, which is ${count(most)}` : ""}. The app can go on a moment later.`, fix: open };
      }
      case "client_key_paused":
        return { text: `${who} was paused, so every request was refused.`, fix: open };
      case "client_key_expired":
        return { text: `${who} had expired. It works again when somebody renews it.`, fix: open };
      case "client_key_replaced":
        return { text: `An app still used the old secret of ${who}. It needs the new one.`, fix: open };
      case "client_key_revoked":
        return { text: `${who} was revoked, but an app still used it.` };
      case "client_key_not_listed":
        return { text: "The gateway does not know the key this request came with." };
      case "model_not_allowed":
        return { text: `${who} may not use ${model}.`, fix: open };
      case "live_not_allowed":
        return { text: `${who} may not start live voice sessions. Its rules can't be counted there.`, fix: open };
      case "token_count_unavailable":
        return { text: `The gateway could not read how much ${who} has used, and it has a limit. So it let nothing through.`, fix: open };
    }
    if (one.error?.kind === "unknown_model") return { text: `No account offers ${model}. The name may be wrong, or the account that had it is gone.`, fix: { text: "Open Models", to: "/models" } };
    if (one.error?.kind === "no_account") {
      const mine = accounts.filter((a) => key?.accounts.some((b) => a.account_ids.includes(b.id)));
      const out = mine.filter((a) => a.state === "needs_sign_in");
      const ended = mine.filter((a) => a.state === "plan_ended");
      const now = [
        out.length > 0 && ` ${list(out.map((a) => a.name))} ${out.length === 1 ? "is" : "are"} signed out now.`,
        ended.length > 0 && ` The ${ended.length === 1 ? "plan" : "plans"} of ${list(ended.map((a) => a.name))} ${ended.length === 1 ? "has" : "have"} ended.`,
      ]
        .filter(Boolean)
        .join("");
      return {
        text: `No account ${who} can use was free to take it.${now}`,
        fix: out.length === 1 ? { text: `Sign ${out[0]!.name} in again`, to: `${accountPage(out[0]!.id)}&signin` } : open,
      };
    }
    return { text: `The gateway refused this itself. No account was asked.`, fix: open };
  }

  if (one.result === "canceled") return { text: `${who} closed the connection before the answer was complete. That happens when someone presses stop.` };

  // only reached from a message of the gateway: the lists have no request that worked
  if (one.result === "worked") {
    const by = one.tries.findLast((t) => !t.error);
    const failed = one.tries.filter((t) => t.error).length + (one.tries_left_out ?? 0);
    return { text: `${by ? (of(by.account)?.name ?? name(by.account)) : "An account"} answered it, after ${plural(failed, "try", "tries")} that failed. The app did not notice.` };
  }

  const last = one.tries.findLast((t) => t.error) ?? one.tries.at(-1);
  const account = of(last?.account);
  const at = last ? (account?.name ?? name(last.account)) : "The provider";
  const times = one.tries.length + (one.tries_left_out ?? 0);
  const tried = times > 1 ? ` The gateway tried ${count(times)} times, then gave up.` : "";
  const used = new Set(one.tries.map((t) => t.account));
  // without names nothing says whether these were all of its accounts
  const alone = key && key.accounts.length > 0 && key.accounts.every((a) => a.id && used.has(a.id)) ? ` ${who} has no other account to go to.` : "";
  const look = account && { text: `Open ${account.name}`, to: accountPage(account.id) };
  const kind = one.error?.kind ?? last?.error?.kind ?? "";
  switch (kind) {
    case "rate_limited":
      return { text: `${at} asked to slow down.${tried}${alone}` };
    case "limit_reached":
      return { text: `${at} reached its limit at the provider.${tried}${alone}`, fix: look };
    case "sign_in":
      return account?.state === "needs_sign_in"
        ? { text: `${at} is signed out.${alone}`, fix: { text: `Sign ${at} in again`, to: `${accountPage(account.id)}&signin` } }
        : { text: `The provider did not accept the sign-in of ${at}.${tried}${alone}`, fix: look };
    case "needs_verification":
      return { text: `Google refuses ${at} until its owner verifies the account.${alone}`, fix: look };
    case "plan_ended":
      return { text: `The provider refuses ${at}: its plan has ended or a payment is due.${alone}`, fix: look };
    case "payment":
      return { text: `The provider wants a payment for ${at} first.${alone}`, fix: look };
    case "forbidden":
      return { text: `The provider did not allow ${at} to do this.${tried}${alone}`, fix: look };
    case "timeout":
      return { text: `${at} gave no answer in time.${tried}${alone}` };
    case "overloaded":
      return { text: `${last ? provider(last.provider) : at} was too busy.${tried}${alone}` };
    case "server_error":
      return { text: `${at} had a fault of its own.${tried}${alone}` };
    case "network":
      return { text: `The gateway could not reach ${at}.${tried}${alone}`, fix: look };
    case "invalid_request":
      return { text: `The provider did not accept what ${who} sent. That is for the person who builds the app.` };
  }
  return { text: `${at} answered with an error.${tried}${alone}` };
}
