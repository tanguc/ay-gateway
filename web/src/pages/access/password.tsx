import { type FormEvent, useState } from "react";
import { api } from "@/api/client";
import { isCode, say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { useMe } from "@/api/session";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogFoot } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/field";
import { useConfirmed } from "@/confirm";
import { whyNot } from "@/confirm/core";
import { toast } from "@/lib/toast";
import { Problem } from "./parts";

/** The current password is in the request itself, so nothing is asked besides */
export function PasswordDialog({ onClose, onDone = onClose }: { onClose: () => void; onDone?: () => void }) {
  const readAgain = useReadAgain();
  const confirmed = useConfirmed();
  const name = useMe()?.person?.name ?? "";
  const [now, setNow] = useState("");
  const [next, setNext] = useState("");
  const [wrong, setWrong] = useState({ now: "", next: "", rest: "" });
  const fail = (more: Partial<typeof wrong>) => setWrong({ now: "", next: "", rest: "", ...more });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (confirmed.busy) return;
    if (!now) return fail({ now: "Type the password you have now." });
    if ([...next].length < 12) return fail({ next: "At least 12 characters. A sentence is fine." });
    fail({});
    try {
      const done = await confirmed.run(() => api.post("/me/password", { current: now, password: next }));
      if (!done) return;
      onDone();
      toast("Your password is changed");
      void readAgain("me", "people", "history");
    } catch (e) {
      if (isCode(e, "wrong_password", "locked")) fail({ now: whyNot(e, "password") });
      else if (isCode(e, "invalid_password")) fail({ next: say(e) });
      else fail({ rest: say(e) });
    }
  };

  return (
    <Dialog title="Change your password" onClose={onClose}>
      <form onSubmit={submit}>
        <DialogBody>
          {/* tells a password manager whose password it is */}
          <input className="vh" type="text" name="username" autoComplete="username" value={name} readOnly tabIndex={-1} aria-hidden="true" />
          <TextField label="Password now" type="password" inputClass="num" autoComplete="current-password" value={now} onChange={setNow} error={wrong.now} autoFocus />
          <TextField
            label="New password"
            type="password"
            inputClass="num"
            autoComplete="new-password"
            value={next}
            onChange={setNext}
            error={wrong.next}
            hint="At least 12 characters. A sentence is fine."
          />
          <p className="sm sec">Your other devices are signed out.</p>
          <Problem>{wrong.rest}</Problem>
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" busy={confirmed.busy}>
            Save
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}
