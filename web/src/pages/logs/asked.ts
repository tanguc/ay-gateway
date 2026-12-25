export type Part = { title: string; text: string; cut: boolean };

type Content = unknown;

function words(content: Content): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((one: { type?: string; text?: unknown }) => (typeof one === "string" ? one : typeof one?.text === "string" ? one.text : ""))
    .filter(Boolean)
    .join("\n");
}

/** The last thing the person or the app said, from the body of any of the APIs. Empty when it can't be told */
export function askedOf(parts: Part[]): string {
  const raw = parts.find((one) => one.title === "REQUEST BODY");
  if (!raw) return "";
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw.text);
  } catch {
    return "";
  }
  if (!body || typeof body !== "object") return "";
  if (typeof body.input === "string") return body.input;
  if (typeof body.prompt === "string") return body.prompt;
  const list = [body.messages, body.input, body.contents].find(Array.isArray) as { role?: string; content?: Content; parts?: Content }[] | undefined;
  for (const one of [...(list ?? [])].reverse()) {
    // Gemini leaves the role out for a single question
    if (!one || (one.role !== "user" && one.role !== undefined)) continue;
    const text = words(one.content ?? one.parts).trim();
    // a result of a tool is no question
    if (text) return text;
  }
  return "";
}
