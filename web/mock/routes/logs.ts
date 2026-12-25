import { bought } from "../data";
import { dayOf, now, offset, refuse, rng, type Routes } from "../lib";

// Failed and refused requests, those of the design. `many` fills the list up
// with 500 and long names, `nolog` has no log file, `nofail` nothing at all

const at = (clock: string, daysBack = 0) => new Date(new Date(`${dayOf(now())}T${clock}${offset}`).getTime() - daysBack * 86_400_000);

type Fail = [clock: string, back: number, consumer: string, model: string, account: string, provider: string, kind: string, status: number];
const opus = "claude-opus-5-6";
const fails: Fail[] = [
  ["16:18:57", 0, "bot", "acme-chat", bought, "openai-compatibility", "server_error", 502],
  ["16:12:33", 0, "laptop", opus, "claude-work.json", "claude", "cut", 0],
  ["14:44:02", 0, "bot", "acme-chat", bought, "openai-compatibility", "server_error", 502],
  ["12:58:05", 0, "client-demo", opus, "claude-client.json", "claude", "rate_limited", 429],
  ["12:56:39", 0, "client-demo", opus, "claude-client.json", "claude", "rate_limited", 429],
  ["11:21:07", 0, "client-demo", opus, "claude-client.json", "claude", "rate_limited", 429],
  ["02:13:09", 0, "nightly-report", opus, "claude-client.json", "claude", "rate_limited", 429],
  ["02:10:37", 0, "nightly-report", opus, "claude-client.json", "claude", "rate_limited", 429],
  ["19:02:11", 1, "laptop", opus, "claude-work.json", "claude", "cut", 0],
  ["02:06:00", 1, "nightly-report", opus, "claude-client.json", "claude", "rate_limited", 429],
];

const requestId = (n: number) => (0x4210a700 + n).toString(16);

function failed([clock, back, consumer, model, account, provider, kind, status]: Fail, n: number) {
  const start = at(clock, back);
  const after = (s: number) => new Date(start.getTime() + s * 1000).toISOString();
  const cut = kind === "cut";
  const slow = kind === "rate_limited";
  const error = { kind: cut ? "network" : kind, ...(status && { status }) };
  const one = (from: number, ms: number, good = false) => ({ account, provider, started: after(from), duration_ms: ms, ...(!good && { error }) });
  return {
    request_id: requestId(n),
    time: start.toISOString(),
    consumer,
    model,
    stream: true,
    result: cut ? "canceled" : "failed",
    duration_ms: cut ? 12_600 : slow ? 31_200 : 7400,
    ...(!cut && { error }),
    count: 1,
    has_text: n < 4 || n > 99,
    tries: cut ? [one(0, 400), one(1, 11_500, true)] : slow ? [one(0, 600), one(10, 900), one(30.9, 200)] : [one(0, 900), one(1.9, 900), one(5.8, 1550)],
  };
}

function refused(clock: string, first: string, count: number, consumer: string, model: string, error: object) {
  return { time: at(clock).toISOString(), first_time: at(first).toISOString(), count, consumer, model, stream: true, result: "refused", duration_ms: 0, tries: [], error, has_text: false };
}

function list(flags: Set<string>) {
  if (flags.has("nofail") || flags.has("empty")) return [];
  const some = [
    ...fails.map(failed),
    refused("16:19:41", "13:31:20", 41, "client-demo", opus, { kind: "key_rule", status: 429, code: "monthly_token_limit_reached" }),
    refused("14:20:55", "13:06:12", 18, "photo-tagger", "claude-sonnet-5-6", { kind: "no_account", status: 503 }),
  ];
  if (flags.has("many")) {
    const roll = rng(7);
    const kinds = ["server_error", "rate_limited", "timeout", "never_heard_of", "sign_in", "cut"];
    for (let n = 100; some.length < 500; n++) {
      const row = failed(["09:00:00", 0, n % 3 ? "a-key-with-a-name-as-long-as-one-can-be-in-this-gateway-0123456" : 'odd <b>name</b> "quoted"', n % 2 ? "acme/a-very-long-model-name-from-a-provider:with-more-text@2026-12-24" : "", "an-account-with-a-very-long-name@example.com.json", "claude", kinds[n % 6]!, 500], n);
      some.push({ ...row, time: new Date(at("09:00:00").getTime() - n * 60_000 * (1 + roll() * 9)).toISOString() });
    }
  }
  return some.sort((a, b) => b.time.localeCompare(a.time));
}

const lines: [string, number, string, string, string, string?][] = [
  ["16:19:04", 0, "error", "conductor.go:812", "openai-compatibility: acme-ai answered with 502, tried 3 times", requestId(0)],
  ["16:05:00", 0, "info", "updater.go:140", "model lists asked again, nothing changed"],
  ["14:20:44", 0, "warning", "limits.go:77", "claude-client has less than 10% of its week left"],
  ["13:31:20", 0, "warning", "clientkeys.go:137", "client key client-demo reached its monthly token limit"],
  ["13:05:31", 0, "error", "copilot.go:301", "copilot-work: the refresh token was refused\nsign in again to use this account"],
  ["12:40:08", 0, "info", "people.go:220", "Alex signed in with a password"],
  ["09:14:27", 0, "warning", "session.go:188", "a wrong management key, 2 times, from 192.0.2.14"],
  ["04:00:03", 0, "info", "usage.go:410", "usage of 2026-12-23 added up and saved"],
  ["22:40:02", 1, "warning", "updater.go:166", "model list of claude-personal could not be read, the one from before is used"],
  ["08:00:19", 3, "error", "watcher.go:92", "the config file was not taken: line 12 has a tab"],
];

function messages(flags: Set<string>) {
  if (flags.has("nofail") || flags.has("nolog")) return [];
  const all = lines.map(([clock, back, level, source, text, request]) => ({ time: `${dayOf(at(clock, back))}T${clock}`, level, source, text, request }));
  if (!flags.has("many")) return all;
  const levels = ["info", "warning", "error"];
  return [...all, ...Array.from({ length: 5000 }, (_, n) => ({ time: `${dayOf(at("08:00:00", 4))}T08:00:00`, level: levels[n % 3]!, source: "a.go:1", text: `line ${n}: ${"a-word-without-any-space-".repeat(n % 7 ? 1 : 12)}<script>alert(1)</script>`, request: undefined }))];
}

/** One page and where the next one starts */
function pageOf<T>(all: T[], query: URLSearchParams, usual: number) {
  const from = Number(query.get("before") || 0);
  const to = from + Math.min(500, Number(query.get("limit") || usual));
  return { some: all.slice(from, to), ...(to < all.length && { next: String(to) }) };
}

export const routes: Routes = {
  "GET /tries": ({ flags, query }) => ({ kept: 500, requests: list(flags).filter((one) => !query.get("request_id") || ("request_id" in one && one.request_id === query.get("request_id"))) }),
  "GET /logs/requests": ({ flags, query }) => {
    const [results, consumer, account, id] = [query.getAll("result"), query.get("consumer"), query.get("account"), query.get("request_id")];
    const all = list(flags).filter(
      (one) =>
        (!results.length || results.includes(one.result)) &&
        (!consumer || one.consumer === consumer) &&
        (!account || (one.tries as { account: string }[]).some((t) => t.account === account)) &&
        // the whole id or its last 8 characters, as the gateway does
        (!id || ("request_id" in one && (one.request_id === id || one.request_id.slice(-8) === id))),
    );
    const { some, next } = pageOf(all, query, 50);
    return { requests: some, total: all.length, next, kept: 500, keeps_text: !flags.has("notext") };
  },
  "GET /logs/requests/text": ({ query }) => {
    if (query.get("id") === requestId(2)) return refuse(413, "log_too_large", "This request is too large to open here.");
    const chat = [
      { role: "system", content: "You help customers of the shop." },
      { role: "user", content: "Do you still have the blue mug in stock?" },
    ];
    return {
      request_id: query.get("id"),
      parts: [
        { title: "REQUEST INFO", text: "Version: 1.9.2\nURL: /v1/chat/completions\nMethod: POST", cut: false },
        { title: "HEADERS", text: "Authorization: Bearer [hidden]\nContent-Type: application/json", cut: false },
        { title: "REQUEST BODY", text: JSON.stringify({ model: "acme-chat", stream: true, messages: chat }), cut: false },
        { title: "API REQUEST 1", text: `Auth: provider=openai-compatibility, auth_id=${bought}`, cut: false },
        { title: "RESPONSE", text: 'Status: 502\nBody:\n{"error":{"message":"internal error, please retry"}}', cut: true },
      ],
    };
  },
  "GET /logs/messages": ({ flags, query }) => {
    const levels = ["info", "warning", "error"];
    const least = levels.indexOf(query.get("level") || "info");
    const { some, next } = pageOf(messages(flags).filter((one) => levels.indexOf(one.level) >= least), query, 100);
    return { messages: some, next, to_file: !flags.has("nolog") };
  },
};
