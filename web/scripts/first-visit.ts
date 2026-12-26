import { chromium } from "playwright-core";

// How long the first visit of each page takes, in the installed Chrome: clicks
// every link of the menu once and prints what the main area holds, with the
// milliseconds since the click. The first line with the title of the page is
// its code, the lines after it are its data coming in. A line without text is
// a blank page.
//   GATEWAY=http://127.0.0.1:8318 NAME=... PASSWORD=... bun scripts/first-visit.ts
//                            a gateway of your own, a test one. Signs in and only reads
//   POINTER=1                the pointer rests on the link before the click, as a hand does
//   WAIT=0                   click right after the sign-in, before the code of the pages is there

const gateway = (process.env.GATEWAY || "http://127.0.0.1:8399").replace(/\/+$/, "");
const name = process.env.NAME ?? "";
const password = process.env.PASSWORD || "example-password";
const pointer = !!process.env.POINTER;
const wait = Number(process.env.WAIT ?? 3000);

const chrome = await chromium.launch({ channel: "chrome" });
const page = await chrome.newPage({ viewport: { width: 1440, height: 1000 } });
await page.goto(`${gateway}/admin`);
if (name) await page.getByLabel("User name").fill(name);
await page.locator("input[type=password]").first().fill(password);
await page.click("button[type=submit]");
await page.waitForSelector("nav.side a.nav");
await page.waitForTimeout(wait);

type Line = [ms: number, chars: number, text: string];
/** Clicks the link and writes down every change of the main area for a second and a half */
function visit(href: string) {
  const link = [...document.querySelectorAll("nav.side a.nav")].find((a) => a.getAttribute("href") === href) as HTMLElement;
  const main = document.querySelector("main")!;
  const lines: Line[] = [];
  const start = performance.now();
  const look = () => {
    const text = main.innerText.replace(/\s+/g, " ").trim();
    if (lines.at(-1)?.[1] !== text.length) lines.push([Math.round(performance.now() - start), text.length, text.slice(0, 48)]);
  };
  const watch = new MutationObserver(look);
  watch.observe(document.body, { subtree: true, childList: true, characterData: true });
  link.click();
  look();
  return new Promise<Line[]>((done) => setTimeout(() => (watch.disconnect(), done(lines)), 1500));
}

const hrefs = await page.evaluate(() => [...document.querySelectorAll("nav.side a.nav")].map((a) => a.getAttribute("href")!));
// the page of the sign-in comes last, it is the only one that was drawn before
for (const href of [...hrefs.slice(1), hrefs[0]!]) {
  if (pointer) {
    await page.hover(`nav.side a.nav[href="${href}"]`);
    await page.waitForTimeout(150);
  }
  const lines = await page.evaluate(visit, href);
  const blank = lines.some(([, chars]) => !chars);
  console.log(`\n${href}${blank ? "   BLANK" : ""}`);
  for (const [ms, chars, text] of lines) console.log(`${String(ms).padStart(6)} ms ${String(chars).padStart(6)} chars  ${text}`);
}
await chrome.close();
