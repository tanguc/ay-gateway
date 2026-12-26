import { expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { holdNav, lazyPage, loadWhenIdle } from "./lazy-page";

const Keys = ({ n = 1 }: { n?: number }) => <p>keys {n}</p>;

/** an import that answers when the test says so */
function file() {
  let done = () => {};
  let fail = () => {};
  let asked = 0;
  const get = () => {
    asked++;
    return new Promise<{ default: typeof Keys }>((yes, no) => {
      done = () => yes({ default: Keys });
      fail = () => no(new Error("no file"));
    });
  };
  return { get, done: () => done(), fail: () => fail(), asked: () => asked };
}

test("draws what waits until the code is there, then the page at once", async () => {
  const code = file();
  const Page = lazyPage(code.get, <i>wait</i>);
  expect(Page.ready()).toBe(false);
  expect(renderToString(<Page />)).toBe("<i>wait</i>");
  const loading = Page.load();
  code.done();
  await loading;
  expect(Page.ready()).toBe(true);
  expect(renderToString(<Page n={2} />)).toContain("keys");
  expect(renderToString(<Page n={2} />)).not.toContain("wait");
});

test("asks for the code once", async () => {
  const code = file();
  const Page = lazyPage(code.get);
  const both = [Page.load(), Page.load()];
  code.done();
  await Promise.all(both);
  await Page.load();
  expect(code.asked()).toBe(1);
});

test("asks again after a try that failed", async () => {
  const code = file();
  const Page = lazyPage(code.get);
  const first = Page.load();
  code.fail();
  await expect(first).rejects.toThrow("no file");
  expect(Page.ready()).toBe(false);
  const second = Page.load();
  code.done();
  await second;
  expect(code.asked()).toBe(2);
  expect(Page.ready()).toBe(true);
});

test("loads in order, one at a time, and goes on after one that failed", async () => {
  const codes = [file(), file(), file()];
  const pages = codes.map((code) => lazyPage(code.get));
  const waits: (() => void)[] = [];
  loadWhenIdle(pages, (run) => waits.push(run));
  const idle = async () => {
    waits.shift()!();
    await Bun.sleep(0);
  };
  expect(codes.map((code) => code.asked())).toEqual([0, 0, 0]);
  await idle();
  expect(codes.map((code) => code.asked())).toEqual([1, 0, 0]);
  expect(waits.length).toBe(0);
  codes[0]!.fail();
  await Bun.sleep(0);
  await idle();
  expect(codes.map((code) => code.asked())).toEqual([1, 1, 0]);
  codes[1]!.done();
  await Bun.sleep(0);
  await idle();
  expect(codes.map((code) => code.asked())).toEqual([1, 1, 1]);
});

test("stops loading when told to", async () => {
  const code = file();
  const waits: (() => void)[] = [];
  const stop = loadWhenIdle([lazyPage(code.get)], (run) => waits.push(run));
  stop();
  waits.shift()!();
  expect(code.asked()).toBe(0);
});

test("a click opens a page with its code at once", async () => {
  const code = file();
  const Page = lazyPage(code.get);
  const loading = Page.load();
  code.done();
  await loading;
  const went: string[] = [];
  holdNav(() => Page)((to) => went.push(to), "/keys");
  holdNav(() => undefined)((to) => went.push(to), "/nowhere");
  expect(went).toEqual(["/keys", "/nowhere"]);
});

test("a click on a page without its code goes there when the code is in", async () => {
  const code = file();
  const Page = lazyPage(code.get);
  const went: string[] = [];
  holdNav<{ replace: boolean }>(() => Page)((to, options) => went.push(`${to} ${options?.replace}`), "/keys", { replace: true });
  expect(went).toEqual([]);
  code.done();
  await Bun.sleep(0);
  expect(went).toEqual(["/keys true"]);
});

test("goes there also when the code can't be had, the page says so itself", async () => {
  const code = file();
  const went: string[] = [];
  holdNav(() => lazyPage(code.get))((to) => went.push(to), "/keys");
  code.fail();
  await Bun.sleep(0);
  expect(went).toEqual(["/keys"]);
});

test("of two clicks the last one counts", async () => {
  const slow = file();
  const Slow = lazyPage(slow.get);
  const There = lazyPage(async () => ({ default: Keys }));
  await There.load();
  const went: string[] = [];
  const nav = holdNav((to) => (to === "/slow" ? Slow : There));
  const go = (to: string) => void went.push(to);
  nav(go, "/slow");
  nav(go, "/there");
  slow.done();
  await Bun.sleep(0);
  expect(went).toEqual(["/there"]);
});

test("warm gets the code first, then calls what the file has for it", async () => {
  const got: string[] = [];
  const Page = lazyPage<object, [string]>(async () => ({ default: Keys, warm: (who) => void got.push(who) }));
  Page.warm("ada");
  expect(got).toEqual([]);
  await Page.load();
  await Bun.sleep(0);
  expect(got).toEqual(["ada"]);
  expect(Page.ready()).toBe(true);
});

test("warm of a file without one, or without its code, does nothing", async () => {
  lazyPage<object, [string]>(async () => ({ default: Keys })).warm("ada");
  const code = file();
  lazyPage<object, [string]>(code.get).warm("ada");
  code.fail();
  await Bun.sleep(0);
});
