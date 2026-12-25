import type { Item } from "./chat";

type Turn = { question?: string; answer: Item[] };

export function inTurns(items: Item[]): Turn[] {
  const out: Turn[] = [];
  for (const one of items) {
    if (one.type === "question") out.push({ question: one.text, answer: [] });
    else {
      if (!out.length) out.push({ answer: [] });
      const { answer } = out.at(-1)!;
      // the same step again right after is one line
      const last = answer.at(-1);
      if (one.type === "tool" && last?.type === "tool" && last.says === one.says && last.state === "done") answer.pop();
      answer.push(one);
    }
  }
  return out;
}
