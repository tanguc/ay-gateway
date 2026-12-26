import { useState } from "react";
import { api, part } from "@/api/client";
import { say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogFoot } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/field";
import { useConfirmed } from "@/confirm";
import { toast } from "@/lib/toast";
import { keyEnd } from "@/lib/words";

/** A key without a name, as the list of keys has it */
export type Nameless = { fingerprint: string; index?: number; last4?: string; note?: string };

/** What people call a key without a name. It is a note, so the key reaches what it did before */
export function LabelDialog({ of, onClose }: { of: Nameless; onClose: () => void }) {
  const readAgain = useReadAgain();
  const confirmed = useConfirmed();
  const [text, setText] = useState(of.note ?? "");
  const [problem, setProblem] = useState("");
  const end = keyEnd(of);
  const save = async () => {
    if (confirmed.busy) return;
    const note = text.trim();
    if (!note && !of.note) return setProblem("Type a name.");
    setProblem("");
    try {
      const done = await confirmed.run(() => api.put(`/keys/${part(of.fingerprint)}/note`, { index: of.index, note }));
      if (!done) return;
      toast(note ? `The key ${end} is called ${note} now` : `The key ${end} has no name now`);
      onClose();
    } catch (e) {
      setProblem(say(e, { key_list_changed: "The list of keys changed meanwhile. Close this and try again.", invalid_note: "This can't be a name. It takes one line of up to 200 characters, and nothing that looks like a key." }));
    } finally {
      void readAgain("keys", "audit");
    }
  };
  return (
    <Dialog title={of.note ? `Change the name of ${end}` : `Give the key ${end} a name`} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <DialogBody>
          <TextField
            label="Name"
            hint="What uses it, or whose it is. Only the name changes: the key, its accounts and its usage stay as they are."
            placeholder="Shop bot, Alex"
            value={text}
            onChange={(next) => {
              setText(next);
              setProblem("");
            }}
            error={problem || undefined}
            maxLength={200}
            autoFocus
          />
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
