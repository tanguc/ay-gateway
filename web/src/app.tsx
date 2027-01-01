import type { QueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { api } from "./api/client";
import { askedCode, codeIn } from "./api/computers";
import { ApiError } from "./api/errors";
import { firstMarks, forgetMarks } from "./api/events";
import { askName, end, session, type SessionInfo, token, wrongHost } from "./api/session";
import { Down, WrongHost } from "./components/down";
import { base } from "./lib/base";
import { lazyPage, loadWhenIdle } from "./lib/lazy-page";
import { ask } from "./shell/state";

const Shell = lazyPage(async () => ({ default: (await import("./shell")).Shell }));
const SignIn = lazyPage(() => import("./pages/sign-in"));

// The secret of a one-time link: out of the address before anything else runs
const link = /^#join=(.+)$/.exec(location.hash)?.[1] ?? "";
if (link) history.replaceState(null, "", location.pathname + location.search);

// The code of a computer that wants to connect: its page opens, after a sign-in too
function openComputer() {
  if (!location.hash.startsWith("#device=")) return;
  askedCode.set(codeIn(location.hash));
  history.replaceState(null, "", `${base}/access/computer`);
}
openComputer();

export function App({ client }: { client: QueryClient }) {
  const now = session.use();
  const [join, setJoin] = useState(link);
  const [down, setDown] = useState(false);
  const unknown = wrongHost.use();

  const start = useCallback(async () => {
    setDown(false);
    // while the gateway is asked who this is
    if (token()) void Shell.load().catch(() => {});
    if (!token()) {
      await askName();
      return end(false, false);
    }
    try {
      const [info] = await Promise.all([api.get<SessionInfo>("/session"), firstMarks().catch(() => {})]);
      session.set({ state: "in", ...info });
    } catch (e) {
      if (e instanceof ApiError && e.code === "unreachable") setDown(true);
      else end(e instanceof ApiError && e.code === "signed_out", false);
    }
  }, []);
  useEffect(() => void start(), [start]);

  // the link again, in a tab that has the page open
  useEffect(() => {
    addEventListener("hashchange", openComputer);
    return () => removeEventListener("hashchange", openComputer);
  }, []);

  // nothing of one person stays for the next
  useEffect(() => {
    if (now.state !== "out") return;
    client.clear();
    forgetMarks();
    ask.set({ open: false });
  }, [now.state, client]);

  // signing in opens the shell, signing out the sign-in page: both have their code by then
  useEffect(() => {
    if (now.state !== "starting") return loadWhenIdle([now.state === "out" ? Shell : SignIn]);
  }, [now.state]);

  if (unknown) return <WrongHost message={unknown} />;
  if (down) return <Down onRetry={start} alone />;
  if (now.state === "starting") return null;
  return join || now.state === "out" ? <SignIn link={join} onLinkDone={() => setJoin("")} ended={now.state === "out" && now.ended} /> : <Shell />;
}
