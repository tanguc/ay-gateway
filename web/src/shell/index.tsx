import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { Link, type NavigateOptions, Redirect, Route, Router, Switch, useLocation, useRouter } from "wouter";
import { useAccounts } from "@/api/accounts";
import { lastHeard, line, watchChanges } from "@/api/events";
import { useCan, useMe } from "@/api/session";
import { useZone } from "@/api/usage";
import { Icon, type IconName } from "@/components/icon";
import { Logo } from "@/components/drawings";
import { Button, IconButton } from "@/components/ui/button";
import { Note } from "@/components/ui/note";
import { Shape } from "@/components/ui/status";
import { NotAllowed, State } from "@/components/ui/states";
import { Toaster } from "@/components/ui/toaster";
import { ConfirmHost } from "@/confirm";
import { cn } from "@/lib/cn";
import { plural, useSecond, useTimes } from "@/lib/format";
import { holdNav, lazyPage, loadWhenIdle } from "@/lib/lazy-page";
import { signOut } from "@/lib/sign-out";
import { type Place, placeAt, places } from "@/routes";
import { Boundary } from "./boundary";
import { Page } from "./page";
import { type Ask, ask, closeAsk, flipAsk, menuOpen, searchOpen, thumb } from "./state";

const Search = lazyPage(async () => ({ default: (await import("./search")).Search }));
const AskPanel = lazyPage<{ ask: Ask; onClose: () => void }>(() => import("@/pages/ask"), <aside className="ai" />);

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const shortcut = (key: string) => (isMac ? `⌘${key}` : `Ctrl ${key}`);

const inPlace = (path: string, now: string) => (path === "/" ? now === "/" : now === path || now.startsWith(`${path}/`));

/** For a link to a page: what the page shows first is asked for when the pointer comes to the link, or the keyboard */
function useWarm() {
  const client = useQueryClient();
  const can = useCan();
  return (one: Place) => {
    const warm = () => one.page.warm(client, can);
    return { onPointerEnter: warm, onPointerDown: warm, onFocus: warm };
  };
}

function usePlaces() {
  const can = useCan();
  return places.filter((one) => !one.area.length || one.area.some((area) => can(area)));
}

export function Shell() {
  const { base } = useRouter();
  // a click on a page whose code is still on its way keeps the page on screen until it is there
  const around = useMemo(() => holdNav<NavigateOptions>((to) => placeAt(to.slice(base.length))?.page), [base]);
  return (
    <Router aroundNav={around}>
      <Frame />
    </Router>
  );
}

function Frame() {
  const [now] = useLocation();
  const can = useCan();
  const panel = ask.use();
  const searching = searchOpen.use();
  const scroll = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLElement>(null);
  useZone(can("usage"));
  const client = useQueryClient();
  useEffect(() => watchChanges(client), [client]);
  const mayAsk = can("ask", "use");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      if (key !== "k" && (key !== "j" || !mayAsk)) return;
      e.preventDefault();
      if (key === "k") searchOpen.set(!searchOpen.get());
      else flipAsk();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [mayAsk]);

  // the code of every page this person can open, in the order of the menu, so that no first click waits for it
  const open = usePlaces();
  const own = !!useMe()?.person;
  useEffect(
    () => loadWhenIdle([...places.filter((one) => open.includes(one) || (own && one.path === "/access")).map((one) => one.page), Search, ...(mayAsk ? [AskPanel] : [])]),
    // usePlaces makes a new list every time, the rights behind it change with the session
    [open.map((one) => one.path).join(), own, mayAsk],
  );

  // a new page starts at its top, also for a keyboard and a screen reader
  const first = useRef(true);
  useEffect(() => {
    menuOpen.set(false);
    if (first.current) {
      first.current = false;
      return;
    }
    scroll.current?.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [now]);

  return (
    <>
    <div className={cn("app", panel.open && "wai")}>
      <a className="vh focus:not-sr-only" href="#main" onClick={(e) => (e.preventDefault(), main.current?.focus())}>
        Skip to content
      </a>
      <Sidebar />
      <div className="col">
        <TopBar />
        <div className="scrl" ref={scroll}>
          <main className="main outline-none" id="main" ref={main} tabIndex={-1}>
            <NotLive />
            <Boundary key={now}>
              <Pages />
            </Boundary>
          </main>
        </div>
        <div className="thumb" ref={thumb.set} />
        <TabBar />
      </div>
      {panel.open && mayAsk && (
        <AskPanel ask={panel} onClose={closeAsk} />
      )}
      {searching && (
        <Search />
      )}
    </div>
    <ConfirmHost />
    <Toaster />
    </>
  );
}

/** Numbers that stand still must not look like those of now */
function NotLive() {
  return line.use() === "lost" ? <Since /> : null;
}

function Since() {
  const now = useSecond();
  const times = useTimes();
  // a moment without an answer is nothing to tell
  if (now.getTime() - lastHeard() < 5000) return null;
  return (
    <Note tone="look" role="status" onPage className="mb-5">
      The gateway does not answer since {times.moment(lastHeard(), now)}. These are its last numbers.
    </Note>
  );
}

function Pages() {
  const open = usePlaces();
  const [now] = useLocation();
  // everybody has a password, sessions and computers of their own
  const own = now === "/access/me" || now === "/access/computer";
  return (
    <Switch>
      {places.map((one) => (
        <Route key={one.path} path={one.path === "/" ? "/" : `${one.path}/*?`}>
          {open.includes(one) || (own && one.path === "/access") ? (
            <one.page />
          ) : (
            <Page title={one.title}>
              <section className="card">
                <NotAllowed what={`Your role does not show ${one.title}`} />
              </section>
            </Page>
          )}
        </Route>
      ))}
      {/* a page of 0.11, gone since. Its links lead to where it went */}
      <Route path="/pools/*?">
        <Redirect to="/keys" replace />
      </Route>
      <Route>
        <Page title="Not found">
          <section className="card">
            <State
              icon="find"
              title="There is no page at this address"
              action={
                <Link href="/" className="btn">
                  Open Overview
                </Link>
              }
            />
          </section>
        </Page>
      </Route>
    </Switch>
  );
}

function Sidebar() {
  const [now] = useLocation();
  const can = useCan();
  const open = menuOpen.use();
  const panel = ask.use();
  const shown = usePlaces();
  const warm = useWarm();
  return (
    <nav className={cn("side", open && "open")} aria-label="Main" id="menu">
      <Link className="brand" href="/">
        <Logo />
      </Link>
      <Find icon="find" text="Search" keys={shortcut("K")} onClick={() => searchOpen.set(true)} />
      {can("ask", "use") && <Find icon="spark" text="Ask AI" keys={shortcut("J")} onClick={flipAsk} open={panel.open} className="ask" />}
      {shown.map((one) => (
        <span key={one.path} className={cn("contents", one.path === "/settings" && "last")}>
          {one.path === "/settings" && <span className="min-h-4 grow" />}
          {one.group && <div className="nl">{one.group}</div>}
          <Link className="nav" href={one.path} aria-current={inPlace(one.path, now) ? "page" : undefined} onClick={() => menuOpen.set(false)} {...warm(one)}>
            <Icon name={one.icon} />
            <span className="grow">{one.title}</span>
            {one.path === "/accounts" && <AccountsMark />}
          </Link>
        </span>
      ))}
      {!shown.some((one) => one.path === "/settings") && <span className="min-h-4 grow" />}
      <Me />
    </nav>
  );
}

type FindProps = { icon: IconName; text: string; keys: string; onClick: () => void; open?: boolean; className?: string };

function Find({ icon, text, keys, onClick, open, className }: FindProps) {
  return (
    <button type="button" className={cn("find", className)} aria-expanded={open} onClick={onClick}>
      <Icon name={icon} size={14} />
      <span className="grow">{text}</span>
      <span className="kbd">{keys}</span>
    </button>
  );
}

function AccountsMark() {
  const { data } = useAccounts();
  const n = data?.filter((one) => ["needs_sign_in", "needs_verification", "plan_ended", "error"].includes(one.state)).length ?? 0;
  if (!n) return null;
  return (
    <span className="st">
      <Shape tone="out" />
      <span className="vh">{plural(n, "account needs you", "accounts need you")}</span>
    </span>
  );
}

function Me() {
  const me = useMe();
  if (!me) return null;
  const name = me.person?.name ?? "Admin key";
  return (
    <div className="me">
      <span className="flex size-[30px] shrink-0 items-center justify-center rounded-full bg-secondary font-bold" aria-hidden="true">
        {me.person ? name.slice(0, 1).toUpperCase() : "K"}
      </span>
      <Link href={me.person ? "/access/me" : "/access"} className="flex min-w-0 grow flex-col">
        <span className="b truncate">{name}</span>
        <span className="sm dim truncate">{me.person?.role_name ?? "Every right"}</span>
      </Link>
      <Button small variant="ghost" onClick={signOut}>
        Sign out
      </Button>
    </div>
  );
}

function TopBar() {
  const open = menuOpen.use();
  const can = useCan();
  return (
    <div className="top">
      <Link href="/" aria-label="Overview">
        <Logo />
      </Link>
      <span className="grow" />
      {can("ask", "use") && <IconButton icon="spark" label="Ask AI" variant="ghost" onClick={flipAsk} />}
      <IconButton icon="find" label="Search" variant="ghost" onClick={() => searchOpen.set(true)} />
      <span className="hm flex">
        <IconButton icon="menu" label="Menu" variant="ghost" aria-expanded={open} aria-controls="menu" onClick={() => menuOpen.set(!open)} />
      </span>
    </div>
  );
}

function TabBar() {
  const [now] = useLocation();
  const open = menuOpen.use();
  // the first four this person may see, the rest is behind More
  const shown = usePlaces();
  const main = ["/", "/usage", "/keys", "/accounts"].flatMap((path) => shown.find((one) => one.path === path) ?? []);
  const warm = useWarm();
  return (
    <nav className="tbar" aria-label="Main, on a phone">
      {main.map((one) => (
        <Link key={one.path} href={one.path} aria-current={inPlace(one.path, now) ? "page" : undefined} {...warm(one)}>
          <Icon name={one.icon} size={20} />
          {one.title}
        </Link>
      ))}
      <button type="button" aria-expanded={open} aria-controls="menu" onClick={() => menuOpen.set(!open)}>
        <Icon name="menu" size={20} />
        More
      </button>
    </nav>
  );
}
