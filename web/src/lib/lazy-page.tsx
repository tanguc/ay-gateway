import { type ComponentType, type ReactNode, useEffect, useState } from "react";

type Code = { load: () => Promise<void>; ready: () => boolean };
export type LazyPage<P = object, W extends unknown[] = []> = ComponentType<P> & Code & { warm: (...given: W) => void };
/** `warm` asks for what the page shows first, before the page is drawn */
type File<P, W extends unknown[]> = { default: ComponentType<P>; warm?: (...given: W) => void };

/**
 * A page with its code in a file of its own. Unlike React.lazy it never suspends:
 * once the file is there the page is drawn at once, also the first time. React
 * keeps the fallback of a Suspense for 300 ms, even when the file took 5.
 * `waiting` stands there only while the file is on its way.
 */
export function lazyPage<P extends object = object, W extends unknown[] = []>(get: () => Promise<File<P, W>>, waiting: ReactNode = null): LazyPage<P, W> {
  let Got: ComponentType<P> | undefined;
  let warm: File<P, W>["warm"];
  let asked: Promise<void> | undefined;
  // a try that failed is forgotten, so the next one asks again
  const load = () =>
    (asked ??= get().then(
      (code) => {
        Got = code.default;
        warm = code.warm;
      },
      (e: unknown) => {
        asked = undefined;
        throw e;
      },
    ));

  function Page(props: P) {
    const [, setThere] = useState(!!Got);
    const [failed, setFailed] = useState<{ why: unknown }>();
    useEffect(() => {
      if (Got) return;
      let here = true;
      load().then(
        () => here && setThere(true),
        (why: unknown) => here && setFailed({ why }),
      );
      return () => void (here = false);
    }, []);
    // for the boundary around the page
    if (failed) throw failed.why;
    return Got ? <Got {...props} /> : waiting;
  }
  return Object.assign(Page, {
    load,
    ready: () => !!Got,
    warm: (...given: W) =>
      void load().then(
        () => warm?.(...given),
        () => {},
      ),
  });
}

const later = (run: () => void) => (typeof requestIdleCallback === "function" ? requestIdleCallback(run, { timeout: 2000 }) : setTimeout(run, 50));

/** Gets the code of each, one after the other, while the browser has nothing else to do. Returns how to stop */
export function loadWhenIdle(pages: Code[], idle: (run: () => void) => unknown = later) {
  let on = true;
  let at = 0;
  const next = () => {
    const one = on ? pages[at++] : undefined;
    if (!one) return;
    const then = () => void idle(next);
    // what failed here is asked again by the click that needs it
    one.load().then(then, then);
  };
  idle(next);
  return () => void (on = false);
}

type Go<O> = (to: string, options?: O) => void;

/**
 * For `aroundNav` of the router. A page whose code is not there yet is opened
 * when it is: the page on screen stays until then, and of two clicks the last one counts.
 */
export function holdNav<O>(pageAt: (to: string) => Code | undefined) {
  let turn = 0;
  return (go: Go<O>, to: string, options?: O) => {
    const mine = ++turn;
    const page = pageAt(to);
    if (!page || page.ready()) return go(to, options);
    // without its code the page says itself that it broke
    const open = () => void (mine === turn && go(to, options));
    page.load().then(open, open);
  };
}
