import { places } from "@/routes";

// The part of Markdown an answer needs. A model writes it, after reading names
// and notes of others, so everything that is not listed here stays text: no
// HTML, no pictures, and links only to pages of the back office.

export type Inline =
  | { t: "text" | "code"; text: string }
  | { t: "b" | "i"; in: Inline[] }
  | { t: "a"; to: string; in: Inline[] };

export type Block =
  | { t: "p" | "h"; in: Inline[] }
  | { t: "ul" | "ol"; rows: { deep: number; n?: number; in: Inline[] }[] }
  | { t: "code"; text: string }
  | { t: "table"; head: Inline[][]; rows: Inline[][][] };

// how far a closing mark is looked for, so odd text can't make this slow
const reach = 2000;

/** The page of the back office behind a link, or null */
export function pageOf(href: string): string | null {
  if (!/^\/(?!\/)[^\\\s\p{Cc}]*$/u.test(href)) return null;
  const url = new URL(href, "http://here.invalid");
  if (url.host !== "here.invalid") return null;
  const path = url.pathname.replace(/^\/admin(?=\/|$)/, "") || "/";
  const known = path === "/" || places.some((one) => one.path !== "/" && (path === one.path || path.startsWith(`${one.path}/`)));
  // without the part behind #: that is where one-time links have their secret
  return known && !path.includes("//") ? path + url.search : null;
}

/** open: the text still grows, so a mark that isn't closed yet counts already */
export function inline(text: string, open = false): Inline[] {
  const out: Inline[] = [];
  let plain = "";
  const push = (one: Inline) => {
    if (plain) out.push({ t: "text", text: plain });
    plain = "";
    out.push(one);
  };
  const until = (mark: string, from: number) => {
    const at = text.slice(from, from + reach).indexOf(mark);
    return at < 0 ? -1 : from + at;
  };
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (c === "\\" && /[\\`*_[\]()#|!-]/.test(text[i + 1] ?? "")) {
      plain += text[i + 1];
      i += 2;
      continue;
    }
    if (c === "`") {
      const mark = /^`+/.exec(text.slice(i, i + 8))![0];
      const close = until(mark, i + mark.length);
      if (close > 0 || open) {
        push({ t: "code", text: text.slice(i + mark.length, close > 0 ? close : undefined).trim() });
        i = close > 0 ? close + mark.length : text.length;
        continue;
      }
    }
    if (c === "*" && /\S/.test(text[i + (text[i + 1] === "*" ? 2 : 1)] ?? "")) {
      const mark = text[i + 1] === "*" ? "**" : "*";
      const close = until(mark, i + mark.length);
      // 2 * 3 * 4 is no emphasis
      const fits = close > 0 && /\S/.test(text[close - 1]!);
      if (fits || (open && close < 0 && mark === "**")) {
        push({ t: mark === "**" ? "b" : "i", in: inline(text.slice(i + mark.length, close > 0 ? close : undefined), open && close < 0) });
        i = close > 0 ? close + mark.length : text.length;
        continue;
      }
    }
    if (c === "[" || (c === "!" && text[i + 1] === "[")) {
      const from = c === "!" ? i + 2 : i + 1;
      const middle = until("](", from);
      const close = middle < 0 ? -1 : until(")", middle + 2);
      if (close > 0 && !text.slice(from, middle).includes("[")) {
        const label = text.slice(from, middle);
        const href = text.slice(middle + 2, close).trim();
        const to = c === "!" ? null : pageOf(href);
        if (to) push({ t: "a", to, in: inline(label) });
        // says where it would go, and does not go there
        else plain += c === "!" || label === href ? label : `${label} (${href})`;
        i = close + 1;
        continue;
      }
    }
    plain += c;
    i++;
  }
  if (plain) out.push({ t: "text", text: plain });
  return out;
}

const fence = /^\s*(```|~~~)/;
const row = /^(\s*)(?:([-*+])|(\d{1,9})[.)])\s+(.*)$/;
const heading = /^\s{0,3}#{1,6}\s+(.*?)\s*#*$/;
const divider = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map((one) => one.trim());

export function blocks(source: string, open = false): Block[] {
  // marks that turn text around could make a name look like another one
  const lines = source.replace(/[\u202a-\u202e\u2066-\u2069\u200e\u200f]/g, "").replace(/\r\n?/g, "\n").split("\n");
  const out: Block[] = [];
  let para: string[] = [];
  const line = (text: string, i: number) => inline(text, open && i === lines.length - 1);
  const flush = (i: number) => {
    if (para.length) out.push({ t: "p", in: inline(para.join("\n"), open && i >= lines.length) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const now = lines[i]!;
    if (fence.test(now)) {
      flush(i);
      const mark = fence.exec(now)![1]!;
      const text: string[] = [];
      while (++i < lines.length && !lines[i]!.trimStart().startsWith(mark)) text.push(lines[i]!);
      out.push({ t: "code", text: text.join("\n") });
      continue;
    }
    if (!now.trim() || /^\s*([-*_])(\s*\1){2,}\s*$/.test(now)) {
      flush(i);
      continue;
    }
    const title = heading.exec(now);
    if (title) {
      flush(i);
      out.push({ t: "h", in: line(title[1]!, i) });
      continue;
    }
    const item = row.exec(now);
    if (item) {
      flush(i);
      const kind = item[2] ? "ul" : "ol";
      const deep = Math.min(3, Math.floor(item[1]!.replaceAll("\t", "  ").length / 2));
      const last = out.at(-1);
      const one = { deep, ...(item[3] && { n: Number(item[3]) }), in: line(item[4]!, i) };
      // a list inside a list stays one list, each row has its own mark
      if (last && (last.t === kind || (deep > 0 && (last.t === "ul" || last.t === "ol")))) (last as Block & { t: "ul" }).rows.push(one);
      else out.push({ t: kind, rows: [one] });
      continue;
    }
    if (now.includes("|") && divider.test(lines[i + 1] ?? "") && (lines[i + 1] ?? "").includes("|")) {
      flush(i);
      const head = cells(now).map((one) => inline(one));
      const rows: Inline[][][] = [];
      i++;
      while (lines[i + 1]?.includes("|")) {
        i++;
        const got = cells(lines[i]!);
        rows.push(head.map((_, n) => inline(got[n] ?? "")));
      }
      out.push({ t: "table", head, rows });
      continue;
    }
    para.push(now.replace(/^\s*>\s?/, "").trim());
  }
  flush(lines.length);
  return out;
}
