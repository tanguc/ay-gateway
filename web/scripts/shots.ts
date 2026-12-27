import { mkdirSync, writeFileSync } from "node:fs";
import { chromium, type Page } from "playwright-core";
import type { Shot } from "./shots.list";

// Opens the built page on the mock server in the installed Chrome, at the three
// widths of the design. Fails on an error in the page, on text that runs out of
// its box and on a page that scrolls sideways. Pictures go to SHOTS.
//   bun run shots            all
//   bun run shots keys       those with "keys" in the name
//   bun run shots =keys-wide that one only
//   SHOTS_TEXT=1             the words of each screen next to its picture
//   SHOTS_WIDTHS=1440,900,390  other widths than those of the design
//   GATEWAY=http://127.0.0.1:8318 ADMIN_KEY=... bun run shots
//                            the pages of a gateway of your own, a test one, as real-<page>.
//                            Signs in with the admin key and only reads

process.env.MOCK_NOW ||= "2026-12-24T16:22:00+01:00";
const gateway = process.env.GATEWAY?.replace(/\/+$/, "");
const pages = ["", "/usage", "/usage/live", "/keys", "/access", "/access?tab=roles", "/accounts", "/models", "/routing", "/logs", "/logs?tab=gateway", "/history", "/settings"];
const real: Shot[] = pages.map((path) => ({ name: `real-${path.slice(1).replace(/\?tab=|\//, "-") || "overview"}`, path, sizes: ["wide", "phone"] }));
const shots: Shot[] = gateway ? real : (await import("./shots.list")).shots;

const out = process.env.SHOTS || "/tmp/bo-shots";
const [wide = 1440, middle = 1000, phone = 380] = (process.env.SHOTS_WIDTHS ?? "").split(",").filter(Boolean).map(Number);
const widths = { wide: [wide, 1000], middle: [middle, 900], phone: [phone, 800] } as const;
const only = process.argv.slice(2);

mkdirSync(out, { recursive: true });
const server = gateway ? null : (await import("../mock/server")).start(0);
const base = gateway ? `${gateway}/` : server!.url;
// a profile of its own, that goes away with it
const chrome = await chromium.launch({ channel: "chrome" });

/** Elements whose text is cut or runs out, and a page wider than the window */
function overflow() {
  const wrong: string[] = [];
  const name = (el: Element) => `${el.tagName.toLowerCase()}.${el.className} "${el.textContent?.trim().slice(0, 40)}"`;
  if (document.documentElement.scrollWidth > innerWidth) wrong.push(`the page is ${document.documentElement.scrollWidth} wide`);
  for (const box of document.querySelectorAll(".scrl, .dlg, .sheet, .card, .sgp")) if (box.scrollWidth > box.clientWidth + 1) wrong.push(`${name(box)} scrolls sideways`);
  const range = document.createRange();
  for (const el of document.querySelectorAll("body *")) {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())) continue;
    if (el.closest(".vh, [aria-hidden=true], svg, option") || !el.checkVisibility()) continue;
    const css = getComputedStyle(el);
    // cut on purpose, with dots, or a slanted head of a column
    if (css.textOverflow === "ellipsis" || css.transform !== "none") continue;
    range.selectNodeContents(el);
    const text = range.getBoundingClientRect();
    const scroller = el.closest(".seg, .tabs, pre, .aib");
    if (scroller && scroller.scrollWidth > scroller.clientWidth) continue;
    if (text.right > innerWidth + 1 || text.left < -1) wrong.push(`${name(el)} is outside the window`);
    const box = el.closest("button, a, td, th, .card, .dlg, .sheet, .note, .tag")?.getBoundingClientRect();
    if (box && text.width && (text.right > box.right + 1.5 || text.left < box.left - 1.5)) wrong.push(`${name(el)} runs out of its box`);
  }
  return [...new Set(wrong)];
}

let bad = 0;
async function shoot(shot: Shot, size: keyof typeof widths) {
  const name = `${shot.name}-${size}`;
  if (only.length && !only.some((one) => (one[0] === "=" ? name === one.slice(1) : name.includes(one)))) return;
  const [width, height] = widths[size];
  const own = await chrome.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
  if (!gateway) await own.clock.setFixedTime(new Date(process.env.MOCK_NOW!));
  if (shot.mock) await own.addCookies([{ name: "mock", value: encodeURIComponent(shot.mock), domain: "127.0.0.1", path: "/admin" }]);
  const page: Page = await own.newPage();
  // the page keeps its session in the tab
  let token = "mock";
  if (gateway) {
    const signedIn = await own.request.post(`${base}admin/api/session`, { data: { key: process.env.ADMIN_KEY ?? "" } });
    if (!signedIn.ok()) throw new Error(`the gateway did not take ADMIN_KEY: ${signedIn.status()} ${await signedIn.text()}`);
    token = (await signedIn.json()).token;
  }
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`error: ${e.message}`));
  page.on("console", (m) => {
    // a refusal is an answer the page has to handle, Chrome logs it by itself
    if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`);
  });
  if (!/out|first|blocked/.test(shot.mock ?? "") && !shot.path.includes("#join")) await page.addInitScript((t) => sessionStorage.setItem("ay-admin-tab", t), token);
  page.setDefaultTimeout(20_000);
  await page.goto(`${base}admin${shot.path}`);
  await page.waitForSelector("h1, h2").catch(() => errors.push("no heading came"));
  await shot.act?.(page, size).catch((e: Error) => errors.push(e.message.split("\n")[0]!));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(shot.wait ?? 350);
  // the page scrolls inside, so the window grows to show all of it
  const full = await page.evaluate(() => {
    const inside = document.querySelector(".scrl");
    return inside && !document.querySelector(".scr") ? innerHeight + inside.scrollHeight - inside.clientHeight : innerHeight;
  });
  errors.push(...(await page.evaluate(overflow)));
  if (full > height) {
    await page.setViewportSize({ width, height: full });
    // Chrome is late with dvh after that
    await page.evaluate((px) => document.querySelector<HTMLElement>(".app")?.style.setProperty("height", `${px}px`), full);
  }
  await page.screenshot({ path: `${out}/${name}.png`, timeout: 60_000 }).catch((e: Error) => errors.push(e.message.split("\n")[0]!));
  // the words of the screen, to set against those of the design
  if (process.env.SHOTS_TEXT) writeFileSync(`${out}/${name}.txt`, await page.evaluate(() => document.body.innerText));
  await own.close();
  if (errors.length) bad++;
  console.log(`${errors.length ? "bad " : "ok  "} ${name}${errors.map((e) => `\n       ${e}`).join("")}`);
}

try {
  const all = shots.flatMap((shot) => (shot.sizes ?? (Object.keys(widths) as (keyof typeof widths)[])).map((size) => () => shoot(shot, size)));
  // four at a time
  await Promise.all(Array.from({ length: 4 }, async () => { for (let next = all.shift(); next; next = all.shift()) await next(); }));
} finally {
  await chrome.close();
  await server?.stop(true);
}
console.log(bad ? `${bad} with problems` : `all fine, pictures in ${out}`);
process.exit(bad ? 1 : 0);
