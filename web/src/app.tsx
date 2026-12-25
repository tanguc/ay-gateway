import type { QueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { api } from "./api/client";
import { ApiError } from "./api/errors";
import { askName, end, session, type SessionInfo, token, wrongHost } from "./api/session";
import { Down, WrongHost } from "./components/down";
import { ask } from "./shell/state";

const Shell = lazy(() => import("./shell").then((m) => ({ default: m.Shell })));
const SignIn = lazy(() => import("./pages/sign-in"));

// The secret of a one-time link: out of the address before anything else runs
const link = /^#join=(.+)$/.exec(location.hash)?.[1] ?? "";
if (link) history.replaceState(null, "", location.pathname + location.search);

export function App({ client }: { client: QueryClient }) {
  const now = session.use();
  const [join, setJoin] = useState(link);
  const [down, setDown] = useState(false);
  const unknown = wrongHost.use();

  const start = useCallback(async () => {
    setDown(false);
    if (!token()) {
      await askName();
      return end(false, false);
    }
    try {
      session.set({ state: "in", ...(await api.get<SessionInfo>("/session")) });
    } catch (e) {
      if (e instanceof ApiError && e.code === "unreachable") setDown(true);
      else end(e instanceof ApiError && e.code === "signed_out", false);
    }
  }, []);
  useEffect(() => void start(), [start]);

  // nothing of one person stays for the next
  useEffect(() => {
    if (now.state !== "out") return;
    client.clear();
    ask.set({ open: false });
  }, [now.state, client]);

  if (unknown) return <WrongHost message={unknown} />;
  if (down) return <Down onRetry={start} alone />;
  if (now.state === "starting") return null;
  return (
    <Suspense fallback={null}>
      {join || now.state === "out" ? <SignIn link={join} onLinkDone={() => setJoin("")} ended={now.state === "out" && now.ended} /> : <Shell />}
    </Suspense>
  );
}
