import { type FormEvent, type ReactNode, useState } from "react";
import { api } from "@/api/client";
import { isCode, say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { Button } from "@/components/ui/button";
import { SecretBox } from "@/components/ui/copy";
import { Dialog, DialogBody, DialogFoot } from "@/components/ui/dialog";
import { Note } from "@/components/ui/note";
import { toast } from "@/lib/toast";
import { ConfirmField, useConfirmed } from "@/confirm";
import { adminKeyRoute, closeRoute, openRoute, type OtherDevices } from "./control";

const notWritten = {
  config_changed: "The config file changed at the same moment. Nothing changed, try again.",
  write_failed: "The gateway can't write its config file. Nothing changed.",
  read_failed: "The gateway can't read its config file. Nothing changed.",
  invalid_config: "The config file has a mistake. Correct it first.",
  no_right: "Only an owner may do this, or the admin key.",
};

type AskProps<T> = {
  title: string;
  children: ReactNode;
  button: string;
  route: string;
  /** when the password is asked */
  note: string;
  send: () => Promise<T>;
  words: Record<string, string>;
  onDone: (answer: T) => void;
  onClose: () => void;
};

/** A change that wants the password in the same dialog */
function AskDialog<T>({ title, children, button, route, note, send, words, onDone, onClose }: AskProps<T>) {
  const confirmed = useConfirmed({ action: `POST ${route}` });
  const [problem, setProblem] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (confirmed.busy) return;
    setProblem("");
    try {
      const answer = await confirmed.run(send);
      if (answer !== undefined) onDone(answer);
    } catch (e) {
      setProblem(say(e, words));
    }
  };
  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={submit}>
        <DialogBody>
          {children}
          <ConfirmField c={confirmed} note={note} autoFocus />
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
          <Button variant="primary" type="submit" busy={confirmed.busy}>
            {button}
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}

type OpenProps = { state: OtherDevices; onClose: () => void };

export function OpenDialog({ state, onClose }: OpenProps) {
  const readAgain = useReadAgain();
  const { address, missing, proxy_here } = state;
  return (
    <AskDialog
      title="Open the gateway to other devices?"
      button="Open it"
      route={openRoute}
      note="Asked every time you open it."
      send={() => api.post<OtherDevices>(openRoute, {})}
      words={{
        ...notWritten,
        no_owner: "No owner has a password yet, so nobody could sign in there. Make an owner with a password first.",
        no_client_keys: "There is no key yet, so the gateway would answer everyone. Make a key first.",
      }}
      onDone={(next) => {
        onClose();
        if (!next.restart_needed) toast("The gateway is open to other devices");
        void readAgain("settings", "people", "gateway", "config-versions", "history");
      }}
      onClose={onClose}
    >
      <Note tone="out" title="More devices can then reach it.">
        {address && `At ${address}. `}They still need a user name and password for this back office, and a key for requests.
      </Note>
      {missing.length > 0 && (
        <div>
          <p>This back office itself opens there only when this is done too:</p>
          <ul className="sec mt-1 flex list-disc flex-col gap-1 pl-5">
            {missing.map((one) => (
              <li key={one.code} className="[overflow-wrap:anywhere]">
                {one.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="sec">{proxy_here ? "It works at once." : "It starts after a restart."} You can close it again here.</p>
    </AskDialog>
  );
}

/** Closing works at once, unless this very device would lose the back office */
export function useClose() {
  const readAgain = useReadAgain();
  const confirmed = useConfirmed({ title: "Close the gateway to other devices?", button: "Close it" });
  const [locks, setLocks] = useState(false);
  const close = async (accept: boolean) => {
    if (confirmed.busy) return;
    try {
      const next = await confirmed.run(() => api.post<OtherDevices>(closeRoute, accept ? { accept_lockout: true } : {}));
      if (!next) return;
      setLocks(false);
      if (!next.restart_needed) toast(next.open === "requests_only" ? "This back office is closed to other devices" : "The gateway is closed to other devices");
      void readAgain("settings", "people", "gateway", "config-versions", "history");
    } catch (e) {
      if (isCode(e, "locks_you_out")) return setLocks(true);
      toast({ text: say(e, notWritten), tone: "warn" });
    }
  };
  const box = locks && (
    <Dialog title="Close it to this device too?" onClose={() => setLocks(false)}>
      <DialogBody>
        <Note tone="out" title="This device loses the back office at once.">
          Only on the gateway's own computer can someone open it again.
        </Note>
      </DialogBody>
      <DialogFoot>
        <Button variant="ghost" onClick={() => setLocks(false)}>
          Cancel
        </Button>
        <Button variant="remove" busy={confirmed.busy} onClick={() => void close(true)}>
          Close it
        </Button>
      </DialogFoot>
    </Dialog>
  );
  return { close: () => void close(false), busy: confirmed.busy, box };
}

export function AdminKeyDialog({ onClose }: { onClose: () => void }) {
  const readAgain = useReadAgain();
  // only here, and gone when the dialog closes
  const [key, setKey] = useState("");
  if (key) {
    return (
      <Dialog title="The new admin key" stay onClose={onClose}>
        <DialogBody>
          <SecretBox secret={key} button="Copy" />
          <p className="sec">You will not see it again. The old key stopped just now, and so did every other session of the admin key.</p>
          <div>
            <p>Give it to what used the old one:</p>
            <ul className="sec mt-1 flex list-disc flex-col gap-1 pl-5">
              <li>ay and ay-bar, where they have the admin key</li>
              <li>Scripts, curl calls and MCP clients that use the management API</li>
              <li>The file where the installer wrote the first admin key</li>
              <li>What makes the config file, if a template, a secret store or a deployment does. Otherwise the old key is back the next time it writes the file</li>
            </ul>
          </div>
        </DialogBody>
        <DialogFoot>
          <Button variant="primary" onClick={onClose}>
            I saved it
          </Button>
        </DialogFoot>
      </Dialog>
    );
  }
  return (
    <AskDialog
      title="Replace the admin key?"
      button="Make a new one"
      route={adminKeyRoute}
      note="Asked every time you replace it."
      send={() => api.post<{ admin_key: string }>(adminKeyRoute, {})}
      words={{
        ...notWritten,
        key_from_environment: "The admin key comes from MANAGEMENT_PASSWORD on the gateway's machine. Change it there. The old key still works.",
        key_not_writable: "The gateway can't write its config file, so it can't keep a new key. The old key still works.",
      }}
      onDone={(answer) => {
        setKey(answer.admin_key);
        void readAgain("history");
      }}
      onClose={onClose}
    >
      <Note tone="out" title="The old admin key stops at once.">
        Everyone who signs in with it needs the new one. Passwords keep working.
      </Note>
      <p className="sec">You see the new key once. Keep it in your password manager.</p>
    </AskDialog>
  );
}
