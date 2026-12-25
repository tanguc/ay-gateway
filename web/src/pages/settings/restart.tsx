import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api } from "@/api/client";
import { isCode, say } from "@/api/errors";
import { type GatewayState, useConfigFile, whereBroken } from "@/api/gateway";
import { type SessionInfo, useMe } from "@/api/session";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogFoot } from "@/components/ui/dialog";
import { Note } from "@/components/ui/note";
import { plural } from "@/lib/format";
import { toast } from "@/lib/toast";
import { type Watch, watchStep } from "./watch";

/** not_supervised: nothing would start it again. config_broken: it would not come back. restarting: one has begun */
export type Restart = { can_restart: boolean; why_not: { code: string; message?: string } | null; running_requests: number; wait_seconds: number };

const route = "/settings/restart";
const readRestart = (signal?: AbortSignal) => api.get<Restart>(route, { signal });
const isAway = (e: unknown) => isCode(e, "unreachable");

/**
 * Restarts the gateway where something starts it again, and says how to do it
 * by hand where nothing does. Either way this page sees it go and come back.
 */
export function RestartDialog({ startedAt, onClose }: { startedAt?: string; onClose: () => void }) {
  const client = useQueryClient();
  const me = useMe();
  const file = useConfigFile();
  const state = useQuery({ queryKey: ["settings", "restart"], queryFn: ({ signal }) => readRestart(signal), gcTime: 0 });
  const [asked, setAsked] = useState<{ wait: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [away, setAway] = useState(false);
  const close = useRef(onClose);
  close.current = onClose;

  const why = state.data?.why_not?.code;
  const begun = asked ?? (why === "restarting" ? { wait: state.data!.wait_seconds } : null);
  const wait = begun?.wait;
  const byHand = !begun && !!state.data && !state.data.can_restart && why !== "config_broken";

  const back = (seconds?: number) => {
    toast(seconds ? `The gateway is back, after ${plural(seconds, "second")}` : "The gateway is back");
    void client.invalidateQueries();
    close.current();
  };
  const done = useRef(back);
  done.current = back;

  // after "Restart now": the old gateway answers until its listener closes, then nobody, then the new one
  useEffect(() => {
    if (wait === undefined) return;
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let goneAt: number | undefined;
    const look = async () => {
      try {
        await api.get<SessionInfo>("/session", { signal: stop.signal });
        const now = await readRestart(stop.signal);
        if (now.why_not?.code !== "restarting") return done.current(goneAt === undefined ? undefined : Math.max(1, Math.round((Date.now() - goneAt) / 1000)));
      } catch (e) {
        if (stop.signal.aborted) return;
        // the admin key is signed out by the restart: the sign-in page takes over
        if (isCode(e, "signed_out")) return;
        if (isAway(e)) goneAt ??= Date.now();
      }
      if (stop.signal.aborted) return;
      setAway(goneAt !== undefined);
      timer = setTimeout(look, 1000);
    };
    timer = setTimeout(look, 1000);
    return () => {
      stop.abort();
      clearTimeout(timer);
    };
  }, [wait]);

  // restarted by hand on its machine: another start, or a silence that ends
  useEffect(() => {
    if (!byHand) return;
    let watch: Watch = { startedAt };
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      let seen: string | null = null;
      try {
        seen = (await api.get<GatewayState>("/gateway", { signal: stop.signal })).started_at ?? "";
      } catch (e) {
        if (stop.signal.aborted || isCode(e, "signed_out")) return;
        // any other refusal is an answer too, so the gateway is there
        if (!isAway(e)) seen = "";
      }
      if (stop.signal.aborted) return;
      const next = watchStep(watch, seen, Date.now());
      watch = next.watch;
      setAway(watch.goneAt !== undefined);
      if (next.back) return done.current(next.seconds);
      timer = setTimeout(look, watch.goneAt === undefined ? 2000 : 1000);
    };
    void look();
    return () => {
      stop.abort();
      clearTimeout(timer);
    };
  }, [byHand, startedAt]);

  const restart = async () => {
    if (busy) return;
    setBusy(true);
    setProblem("");
    try {
      const answer = await api.post<Restart>(route, {});
      setAsked({ wait: answer.wait_seconds });
    } catch (e) {
      // somebody else was faster: wait with them
      if (isCode(e, "restarting")) setAsked({ wait: state.data?.wait_seconds ?? 25 });
      else if (isCode(e, "not_supervised", "config_broken")) void state.refetch();
      else setProblem(say(e));
    } finally {
      setBusy(false);
    }
  };

  const running = state.data?.running_requests ?? 0;
  const seconds = plural(wait ?? state.data?.wait_seconds ?? 25, "second");
  const noNew = "New requests get no connection until the gateway is back, so apps have to try again.";

  if (away || begun) {
    return (
      <Dialog title="The gateway restarts" onClose={onClose}>
        <DialogBody>
          {away ? (
            <Note tone="soon" role="status" title="It does not answer right now">
              Keep this page open. It goes on by itself when the gateway is back.
            </Note>
          ) : (
            <Note tone="soon" role="status" title="It lets the running requests finish">
              That takes at most {seconds}. {noNew}
            </Note>
          )}
          {!me?.person && <p className="sec">You are signed in with the admin key, so you sign in again when it is back.</p>}
        </DialogBody>
        <DialogFoot>
          <Button onClick={onClose}>Don't wait</Button>
        </DialogFoot>
      </Dialog>
    );
  }

  if (state.data?.can_restart) {
    return (
      <Dialog title="Restart the gateway?" onClose={onClose}>
        <DialogBody>
          <p>
            {running ? `The ${plural(running, "running request")} ${running === 1 ? "gets" : "get"} at most ${seconds} to finish.` : "No request is running right now."} {noNew}
          </p>
          <p className="sec">{me?.person ? "You stay signed in." : "You are signed in with the admin key, so you sign in again afterwards."} This page waits, and goes on by itself when the gateway is back.</p>
          {problem && (
            <p className="sm bad" role="alert">
              {problem}
            </p>
          )}
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" busy={busy} onClick={() => void restart()}>
            Restart now
          </Button>
        </DialogFoot>
      </Dialog>
    );
  }

  return (
    <Dialog title="Restart the gateway" onClose={onClose}>
      <DialogBody>
        {state.isPending ? (
          <p className="sec">Reading</p>
        ) : state.isError ? (
          <p className="sm bad" role="alert">
            {say(state.error)}
          </p>
        ) : why === "config_broken" ? (
          <Note tone="out" title="It would not start again with this config file">
            {file.broken ? `${whereBroken(file.data?.problem)} ` : ""}Correct the file or put back the running settings, then restart.
          </Note>
        ) : (
          <>
            <p>The gateway can't restart itself here: nothing on its machine would start it again. Restart it on the gateway's machine, the way you start it there.</p>
            <p className="sec">
              Running requests get at most {seconds} to finish. {noNew} This page waits, and goes on by itself when the gateway is back.
            </p>
          </>
        )}
      </DialogBody>
      <DialogFoot>
        <Button onClick={onClose}>Close</Button>
      </DialogFoot>
    </Dialog>
  );
}
