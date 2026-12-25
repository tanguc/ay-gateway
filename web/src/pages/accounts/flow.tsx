import { useEffect, useRef, useState } from "react";
import { say } from "@/api/errors";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { copyText } from "@/components/ui/copy";
import { DialogBody, DialogFoot } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { useNow } from "@/lib/format";
import { type Reach, type SignedIn, type SignInStart, signInAddress, signInState, signInStop } from "./api";
import { safeLink } from "./logic";

type Props = {
  start: SignInStart;
  /** below the steps */
  note?: string;
  back: string;
  next: string;
  onBack: () => void;
  onDone: (account?: SignedIn, reach?: Reach) => void;
};

/** A sign-in goes on until it is done or left. Its state lives here and nowhere else */
export function useSignIn(start: SignInStart, onDone: Props["onDone"]) {
  const [problem, setProblem] = useState("");
  const [over, setOver] = useState(false);
  const done = useRef(false);
  const without = useRef(0);
  const told = useRef(onDone);
  told.current = onDone;

  const look = async () => {
    if (done.current) return true;
    const now = await signInState(start.state);
    if (done.current) return true;
    if (now.status === "wait") return false;
    // the account can come a moment after the yes
    if (now.status === "ok" && !now.requires_sign_in && !now.account && ++without.current < 6) return false;
    done.current = true;
    if (now.status === "ok" && !now.requires_sign_in) {
      told.current(now.account, now.reach);
      return true;
    }
    setOver(true);
    setProblem(now.error || "The provider did not accept this sign-in.");
    return true;
  };
  const looking = useRef(look);
  looking.current = look;

  useEffect(() => {
    const timer = setInterval(() => {
      // a lost connection is not the end of the sign-in
      void looking.current().catch(() => {});
    }, 3000);
    return () => clearInterval(timer);
  }, [start.state]);

  // however it is left: Back, the cross or another page
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      setTimeout(() => {
        if (here.current || done.current) return;
        done.current = true;
        void signInStop(start.state).catch(() => {});
      });
    };
  }, [start.state]);
  return { problem, setProblem, over, look };
}

const link = "btn self-start";

/** The two ways to sign in: a code to type at the provider, or an address to bring back */
export function SignInSteps({ start, note, back, next, onBack, onDone }: Props) {
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const now = useNow();
  const [began] = useState(() => now.getTime());
  const flow = useSignIn(start, onDone);
  const page = safeLink(start.url);
  const device = !!start.device && !!start.code;
  const minutes = start.expires_in ? Math.ceil((began + start.expires_in * 1000 - now.getTime()) / 60_000) : null;

  const go = async () => {
    flow.setProblem("");
    if (!device && !address.trim()) return flow.setProblem("Paste the address of the last page.");
    setBusy(true);
    try {
      if (!device) await signInAddress(start.state, address.trim());
      for (let tries = 0; tries < (device ? 1 : 20); tries++) {
        if (await flow.look()) return;
        await new Promise((r) => setTimeout(r, 750));
      }
      flow.setProblem(device ? "The provider has not said yes yet. Finish there first, it can take a few seconds." : "The provider still thinks about it. This goes on by itself when it answers.");
    } catch (e) {
      flow.setProblem(
        say(e, {
          wrong_address: "This address is not from this sign-in. Copy the whole address of the last page, with everything behind the question mark.",
          sign_in_over: "This sign-in is over. Go back and start again.",
        }),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy && !flow.over) void go();
      }}
    >
      <DialogBody>
        {!page ? (
          <p className="bad" role="alert">
            The gateway sent an address this page does not open. Try again, or sign in with the command line.
          </p>
        ) : device ? (
          <>
            <div className="flex flex-col gap-1.5">
              <h3 className="font-semibold">1. Copy this code</h3>
              <Note className="items-center">
                <span className="code grow select-all [overflow-wrap:anywhere]">{start.code}</span>
                <Button small icon="copy" onClick={() => void copyText(start.code!)}>
                  Copy
                </Button>
              </Note>
            </div>
            <div className="flex flex-col gap-1.5">
              <h3 className="font-semibold [overflow-wrap:anywhere]">2. Open {page.host + page.pathname.replace(/\/$/, "")} and paste it</h3>
              <p className="sec">Sign in there as the account the gateway should use.</p>
              <a className={link} href={page.href} target="_blank" rel="noopener noreferrer">
                Open the page
              </a>
            </div>
            {!flow.over && (
              <p className="sec flex items-center gap-2" role="status">
                <Icon name="clock" className="shrink-0 text-warning" />
                {minutes === null ? "Waiting for you." : minutes > 0 ? `Waiting for you. The code works for ${minutes} more ${minutes === 1 ? "minute" : "minutes"}.` : "The code has ended. Start again."}
              </p>
            )}
          </>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <h3 className="font-semibold">1. Sign in at {page.host}</h3>
              <p className="sec">In a private window, so your browser does not pick another account.</p>
              <div className="flex flex-wrap gap-2">
                <a className={link} href={page.href} target="_blank" rel="noopener noreferrer">
                  Open the sign-in page
                </a>
                <Button variant="ghost" icon="copy" onClick={() => void copyText(page.href)}>
                  Copy the link
                </Button>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <h3 className="font-semibold">2. Paste where you end up</h3>
              <p className="sec">The last page does not load. That is normal. Copy its whole address.</p>
              <TextField
                label={<span className="vh">Address of the last page</span>}
                placeholder="http://localhost:54545/callback?code=..."
                value={address}
                onChange={(text) => {
                  setAddress(text);
                  if (!flow.over) flow.setProblem("");
                }}
                spellCheck={false}
              />
            </div>
          </>
        )}
        {flow.problem && (
          <p className="sm bad [overflow-wrap:anywhere]" role="alert">
            {flow.problem}
          </p>
        )}
        {note && <p className="sm sec">{note}</p>}
      </DialogBody>
      <DialogFoot>
        <Button variant="ghost" onClick={onBack}>
          {back}
        </Button>
        <Button variant="primary" type="submit" busy={busy} disabled={!page || flow.over}>
          {next}
        </Button>
      </DialogFoot>
    </form>
  );
}
