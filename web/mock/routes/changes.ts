import type { Ctx, Routes } from "../lib";

// What changed, as internal/adminpage/events.go tells it. The data of the mock stays
// as it is but for the changes of this browser, which the page reads again by itself.
// `?mock=nostream` has no stream, `?mock=traffic` says each second that there was a request

const marks = ({ flags }: Ctx) => {
  const now = [...flags].sort().join();
  const turn = flags.has("traffic") ? String(Math.floor(Date.now() / 1000)) : "0";
  return Object.fromEntries(["accounts", "limits", "seen", "config", "usage", "people", "history", "logs", "messages", "models", "prices", "me"].map((part) => [part, ["usage", "seen", "logs"].includes(part) ? now + turn : now]));
};

export const routes: Routes = {
  "GET /changes": (ctx) => ({ parts: marks(ctx) }),
  "GET /events": (ctx) => {
    if (ctx.flags.has("nostream")) return new Response(null, { status: 503 });
    const text = new TextEncoder();
    let timer: ReturnType<typeof setInterval>;
    const stream = new ReadableStream({
      start(to) {
        let sent: Record<string, string> = {};
        const next = () => {
          const now = marks(ctx);
          const news = Object.fromEntries(Object.entries(now).filter(([part, mark]) => sent[part] !== mark));
          sent = now;
          to.enqueue(text.encode(Object.keys(news).length ? `event: changes\ndata: ${JSON.stringify(news)}\n\n` : ":\n\n"));
        };
        next();
        timer = setInterval(next, 1000);
      },
      cancel: () => clearInterval(timer),
    });
    return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" } });
  },
};
