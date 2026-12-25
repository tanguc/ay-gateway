import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api } from "@/api/client";
import { ApiError } from "@/api/errors";
import type { GatewayState } from "@/api/gateway";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogFoot } from "@/components/ui/dialog";
import { Note } from "@/components/ui/note";
import { toast } from "@/lib/toast";
import { type Watch, watchStep } from "./watch";

/**
 * The gateway has no request for a restart, so a person does it on its machine.
 * This page sees the gateway go and come back, and goes on by itself.
 */
export function RestartDialog({ startedAt, onClose }: { startedAt?: string; onClose: () => void }) {
  const client = useQueryClient();
  const [away, setAway] = useState(false);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    let watch: Watch = { startedAt };
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      let seen: string | null = null;
      try {
        seen = (await api.get<GatewayState>("/gateway", { signal: stop.signal })).started_at ?? "";
      } catch (e) {
        if (stop.signal.aborted) return;
        // signed out by the restart: the sign-in page takes over
        if (e instanceof ApiError && e.code === "signed_out") return;
        // any other refusal is an answer too, so the gateway is there
        if (!(e instanceof ApiError) || e.code !== "unreachable") seen = "";
      }
      if (stop.signal.aborted) return;
      const next = watchStep(watch, seen, Date.now());
      watch = next.watch;
      setAway(watch.goneAt !== undefined);
      if (next.back) {
        toast(next.seconds ? `The gateway is back, after ${next.seconds} ${next.seconds === 1 ? "second" : "seconds"}` : "The gateway is back");
        void client.invalidateQueries();
        return close.current();
      }
      timer = setTimeout(look, watch.goneAt === undefined ? 2000 : 1000);
    };
    void look();
    return () => {
      stop.abort();
      clearTimeout(timer);
    };
  }, [client, startedAt]);

  return (
    <Dialog title={away ? "The gateway restarts" : "Restart the gateway"} onClose={onClose}>
      <DialogBody>
        {away ? (
          <Note tone="soon" role="status" title="It does not answer right now">
            Keep this page open. It goes on by itself when the gateway is back.
          </Note>
        ) : (
          <>
            <p>The gateway does not restart itself. Do it on the machine it runs on, the way you start it there.</p>
            <p className="sec">Running requests get a moment to finish. This page waits for the gateway, and goes on by itself when it is back.</p>
          </>
        )}
      </DialogBody>
      <DialogFoot>
        <Button onClick={onClose}>{away ? "Don't wait" : "Close"}</Button>
      </DialogFoot>
    </Dialog>
  );
}
