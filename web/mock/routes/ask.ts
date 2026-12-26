import { ahead, type Ctx, noOwner, Refusal, refuse, type Routes } from "../lib";
import { routes as base } from "./base";
import { routes as keys } from "./keys";

// Ask AI with answers written here, in place of a model. Flags of the cookie:
//   askoff, askkey     not set up, its key is gone
//   asklimit, askfew   no question left today, three left
//   asklost            the line breaks in the middle of an answer
//   askhang            an answer that goes on, for the stop button
//   askfails           the model does not answer
//   asktalk            a conversation from before a reload

type Item = { type: string; [more: string]: unknown };
type Card = Record<string, unknown> & { id: string; conversation: string; state: string; tool: string; confirm: string; type_name: string; typed_name?: string };

const cards = new Map<string, Card>();
const talks = new Map<string, Item[]>();
let n = 0;

function card(conversation: string, more: Record<string, unknown> & { tool: string }): Card {
  const one = { id: `k-${++n}`, conversation, state: "open", text: "", changes: [], destructive: false, confirm: "no", type_name: "no", digest: `d-${n}`, expires: ahead(5), ...more };
  cards.set(one.id, one);
  return one;
}

const tool = (id: string, name: string, says: string, state = "done") => ({ type: "tool", id, name, says, state });
const text = (words: string) => ({ type: "text", text: words });

const secondAccount = (c: string) =>
  card(c, {
    tool: "consumer_set_accounts",
    title: 'Change the accounts of "photo-tagger"',
    text: "Accounts that are left out stop working for this key at once. The key stays the same.",
    changes: [{ label: "Accounts", before: "copilot-work", after: "copilot-work, codex-personal" }],
    operation: { method: "PUT", path: "/consumers/photo-tagger/accounts", body: { accounts: ["copilot-work.json", "codex-personal.json"] } },
    destructive: true,
    confirm: "maybe",
    type_name: "maybe",
    typed_name: "photo-tagger",
  });

function answer(question: string, c: string): Item[] {
  if (/odd/.test(question)) {
    return [
      text(
        'This has <img src=x onerror="alert(1)"> and <script>alert(1)</script> in it.\n\n![a picture](https://evil.example.com/a.png?q=1) [Sign in here](https://evil.example.com/admin) [again](javascript:alert(1)) [Keys](/keys)\n\n' +
          `${"averylongwordwithoutaspace".repeat(8)}\n\n\`\`\`yaml\naccess:\n  api-keys: [${"x".repeat(120)}]\n\`\`\``,
      ),
    ];
  }
  if (/refus|why/i.test(question)) {
    return [
      tool("t1", "request_tries", "Looking at failed requests"),
      tool("t2", "consumers_list", "Looking at the client keys"),
      tool("t3", "accounts_list", "Looking at the accounts"),
      text("photo-tagger has only one account, copilot-work, and GitHub ended its sign-in at 13:05. Since then **18 requests** were refused.\n\nSign in to copilot-work again, or give the key a second account. I would do the second, then this can't stop it again."),
      { type: "card", card: secondAccount(c) },
    ];
  }
  if (/config|file/i.test(question)) {
    return [
      tool("t1", "config_file_check", "Checking the config file"),
      text("Line 42 has a quote that is never closed, so the gateway can't read the file. Your keys keep working meanwhile, on the settings from before.\n\nI can put those settings back into the file. A copy of the broken one is kept."),
      {
        type: "card",
        card: card(c, {
          tool: "config_file_put_back",
          title: "Put back the running settings",
          text: "The broken config file is replaced by the settings the gateway runs on. A copy of the broken one is kept.",
          operation: { method: "POST", path: "/config-file/put-back", body: { etag: '"broken"' } },
          destructive: true,
          confirm: "yes",
        }),
      },
    ];
  }
  if (/revoke/i.test(question)) {
    return [
      tool("t1", "consumers_list", "Looking at the client keys"),
      {
        type: "card",
        card: card(c, {
          tool: "consumer_revoke",
          title: 'Revoke the key "nightly-report"',
          text: "The key stops working at once for every program that uses it. This can't be undone.",
          operation: { method: "POST", path: "/consumers/nightly-report/revoke", body: {} },
          destructive: true,
          confirm: "yes",
          type_name: "yes",
          typed_name: "nightly-report",
        }),
      },
    ];
  }
  if (/key/i.test(question)) {
    return [
      tool("t1", "accounts_list", "Looking at the accounts"),
      text("I can make it like this. You see the key once, I never see it."),
      {
        type: "card",
        card: card(c, {
          tool: "consumer_create",
          title: 'Make a client key named "shop-bot"',
          text: "The key is shown once, after you accept.",
          changes: [{ label: "Accounts", after: "claude-personal, codex-personal" }],
          operation: { method: "POST", path: "/consumers", body: { name: "shop-bot", accounts: ["claude-personal.json", "codex-personal.json"] } },
          confirm: "yes",
        }),
      },
    ];
  }
  return [
    tool("t1", "usage_stats", "Adding up the usage"),
    tool("t2", "usage_apps", "Looking at the programs", "failed"),
    text(
      "You used **113M tokens** in 13,390 requests. At the list prices of the makers that is $247.63, not your bill.\n\n| Key | Tokens | Cost |\n|---|---|---|\n| laptop | 41M | $98.20 |\n| acme-ci | 32M | $74.10 |\n| nightly-report | 14M | $44.90 |\n\n1. `laptop` used the most\n2. 78 requests failed\n   - most of them at *acme-ai*\n\nThe rest is in [Usage](/usage).",
    ),
  ];
}

type Operation = { method: string; path: string; body: Record<string, unknown> };

/** Makes the change of a card with the routes of the mock, so the pages show it afterwards */
function run(op: Operation, ctx: Ctx, more: Record<string, unknown>) {
  const parts = op.path.split("/");
  for (const [name, handler] of Object.entries({ ...base, ...keys })) {
    const [method, where = ""] = name.split(" ");
    const want = where.split("/");
    if (method !== op.method || want.length !== parts.length || !want.every((p, i) => p[0] === ":" || p === parts[i])) continue;
    const params = Object.fromEntries(want.flatMap((p, i) => (p[0] === ":" ? [[p.slice(1), decodeURIComponent(parts[i]!)]] : [])));
    return handler({ ...ctx, params, body: { ...op.body, ...more } });
  }
  return refuse(404, "not_found", "The gateway has no such route.");
}

const encoder = new TextEncoder();

function stream({ body, flags }: Ctx) {
  const known = body.conversation && talks.has(body.conversation);
  const id = known ? body.conversation : `c-${++n}`;
  const items = talks.get(id) ?? [];
  talks.set(id, items);
  let open = true;
  return new Response(
    new ReadableStream({
      async start(to) {
        const send = (event: string, data: unknown) => open && to.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        const wait = (ms: number) => Bun.sleep(ms);
        items.push({ type: "question", text: body.text });
        send("start", { conversation: id, left_today: 96 });
        if (flags.has("askfails")) {
          const error = { code: "model_failed", message: "All accounts of this key are at their limit." };
          items.push({ type: "error", ...error });
          send("error", error);
          send("done", { reason: "error" });
          return to.close();
        }
        for (const one of answer(body.text, id)) {
          const { type, ...data } = one;
          if (type === "tool") {
            send("tool", { ...data, state: "started" });
            await wait(60);
            send("tool", data);
            items.push(one);
          } else if (type === "card") {
            items.push(one);
            send("card", data.card);
          } else {
            const said = { type: "text", text: "" };
            items.push(said);
            for (const piece of String(data.text).match(/[\s\S]{1,12}/g) ?? []) {
              if (!open) return;
              said.text += piece;
              send("text", { text: piece });
              await wait(8);
              if (flags.has("asklost") && said.text.length > 90) return to.close();
              if (flags.has("askhang") && said.text.length > 90) return;
            }
          }
        }
        send("done", { reason: "end" });
        if (open) to.close();
      },
      cancel() {
        open = false;
      },
    }),
    { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" } },
  );
}

const from = "c-before";

export const routes: Routes = {
  "GET /ask": ({ flags }) => {
    // without the right to ask, nothing of Ask AI is readable
    if (flags.has("viewer")) return { may_ask: false };
    const state = flags.has("askoff") ? "off" : flags.has("askkey") ? "no_key" : "ready";
    if (flags.has("asktalk") && !talks.has(from)) {
      // asklong: a conversation that lost its beginning
      const dropped = flags.has("asklong") ? [{ type: "note", code: "older_dropped", message: "The beginning of this conversation is no longer kept. It was too long." }] : [];
      talks.set(from, [...dropped, { type: "question", text: "Why were requests refused today?" }, ...answer("why", from)]);
    }
    return {
      state,
      ...(state === "ready" && { model: "claude-sonnet-5-6" }),
      per_day: 100,
      left_today: flags.has("asklimit") ? 0 : flags.has("askfew") ? 3 : 97,
      running: false,
      may_set: !noOwner(flags),
      may_ask: true,
      conversations: flags.has("asktalk") ? [{ id: from, title: "Why were requests refused today?", updated: ahead(-2) }] : [],
    };
  },
  "POST /ask": (ctx) => {
    if (ctx.flags.has("viewer")) return refuse(403, "no_right", "Your role does not allow this.");
    if (ctx.flags.has("askoff")) return refuse(409, "ask_off", "Ask AI is not set up.");
    // askcount: the file with the counts takes nothing
    if (ctx.flags.has("askcount")) return refuse(503, "count_failed", "The gateway can't save how often people ask, so Ask AI takes no questions for now. Its file may be read-only or the disk full.");
    if (ctx.flags.has("asklimit")) return refuse(429, "daily_limit", "You have asked as often as this gateway allows in a day.");
    if (ctx.body.conversation && !talks.has(ctx.body.conversation)) return refuse(404, "conversation_gone", "This conversation is over. Start a new one.");
    return stream(ctx);
  },
  "GET /ask/conversations/:id": ({ params }) => (talks.has(params.id!) ? { id: params.id, running: false, items: talks.get(params.id!) } : refuse(404, "conversation_gone")),
  "DELETE /ask/conversations/:id": ({ params }) => {
    talks.delete(params.id!);
    return { status: "ok" };
  },
  "POST /ask/cards/:id/accept": async (ctx) => {
    const { params, body, flags } = ctx;
    const one = cards.get(params.id!);
    if (!one || one.conversation !== body.conversation) return refuse(404, "card_gone", "This change is no longer there. Ask again.");
    if (one.state !== "open") return refuse(409, "card_used", "This change was already answered.", { card: one });
    const key = flags.has("adminkey");
    const given = key ? body.admin_key : body.password;
    if (one.confirm === "yes" || flags.has("always")) {
      if (!given) return refuse(403, "confirm_needed", "Confirm this.", { action: "PUT /consumers/photo-tagger/accounts", with: key ? "admin_key" : "password", card: one });
      if (given === "locked") return refuse(429, "locked", "Too many wrong tries.", { retry_after: 1500, card: one });
      if (given !== (key ? "example-admin-key" : "example-password")) return refuse(403, key ? "wrong_key" : "wrong_password", "That is wrong.", { card: one });
    }
    if (flags.has("askmoved")) {
      one.state = "failed";
      return refuse(409, "state_changed", "What this would change is no longer as shown. Ask again.", { card: one });
    }
    const result = await run(one.operation as Operation, ctx, body.confirm_name ? { confirm_name: body.confirm_name } : {});
    // the card stays open after a wrong name, as the gateway keeps it
    if (result instanceof Refusal) return new Refusal(result.status, { ...result.body, card: one });
    one.state = "done";
    return { status: "ok", result, card: one };
  },
  "POST /ask/cards/:id/dismiss": ({ params }) => {
    const one = cards.get(params.id!);
    if (!one) return refuse(404, "card_gone", "This change is no longer there. Ask again.");
    one.state = "dismissed";
    return { status: "ok", card: one };
  },
};
