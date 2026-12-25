export type SseEvent = { event: string; data: string };

/** Splits a stream of server-sent events. EventSource can't send the token, so pages read it with fetch */
export function sseParser(emit: (e: SseEvent) => void) {
  let rest = "";
  let event = "";
  let data: string[] = [];
  return (chunk: string) => {
    rest += chunk;
    const lines = rest.split(/\r\n|\n|\r(?!$)/);
    rest = lines.pop() ?? "";
    for (const line of lines) {
      if (line === "") {
        if (data.length) emit({ event: event || "message", data: data.join("\n") });
        event = "";
        data = [];
      } else if (!line.startsWith(":")) {
        const at = line.indexOf(":");
        const name = at < 0 ? line : line.slice(0, at);
        const value = at < 0 ? "" : line.slice(at + 1).replace(/^ /, "");
        if (name === "event") event = value;
        if (name === "data") data.push(value);
      }
    }
  };
}

/** beat is called for whatever comes, also for the comments that only keep the line open */
export async function readEvents(answer: Response, emit: (e: SseEvent) => void, beat?: () => void) {
  const reader = answer.body!.pipeThrough(new TextDecoderStream()).getReader();
  const feed = sseParser(emit);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    beat?.();
    feed(value);
  }
}
