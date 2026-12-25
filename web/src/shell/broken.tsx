import { useState } from "react";
import { putBack, useConfigFile, useReadAgain, whereBroken } from "@/api/gateway";
import { say } from "@/api/errors";
import { useCan } from "@/api/session";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogFoot } from "@/components/ui/dialog";
import { Note } from "@/components/ui/note";
import { Icon } from "@/components/icon";
import { ConfirmField, useConfirmed } from "@/confirm";
import { toast } from "@/lib/toast";

/** Reads the file again and says what came out of it */
export function useCheckAgain() {
  const file = useConfigFile();
  const readAgain = useReadAgain();
  return async () => {
    const { data, isError } = await file.refetch();
    if (isError) return toast({ text: "The gateway does not answer.", tone: "warn" });
    if (!data?.valid) return toast("Checked again. The file is still not valid.");
    await readAgain();
    toast("The file is right again");
  };
}

/** The running settings also hold the accounts and the routing */
export function useMayPutBack() {
  const can = useCan();
  return can("settings", "change") && can("accounts", "change") && can("routing", "change");
}

/** On every page while the config file is broken */
export function BrokenBanner({ locked }: { locked: boolean }) {
  const [open, setOpen] = useState(false);
  const file = useConfigFile();
  const may = useMayPutBack();
  const check = useCheckAgain();
  // the gateway was started without a file it could keep
  const cant = file.data?.refused?.code === "not_kept";
  return (
    <>
      <Note
        tone="look"
        role="alert"
        onPage
        title={locked ? "You can look here, but not change anything" : "The config file is broken"}
        action={
          <span className="flex flex-wrap gap-2">
            {may && !cant && (
              <Button small variant="primary" onClick={() => setOpen(true)}>
                Put back the running settings
              </Button>
            )}
            <Button small onClick={check}>
              I corrected the file, check again
            </Button>
          </span>
        }
      >
        {whereBroken(file.data?.problem)} Your keys keep working. The gateway runs on the settings from before this edit.
        {cant && " It can't put them back into the file, so correct the file by hand."}
      </Note>
      {open && <PutBackDialog onClose={() => setOpen(false)} />}
    </>
  );
}

export function PutBackDialog({ onClose }: { onClose: () => void }) {
  const file = useConfigFile();
  const readAgain = useReadAgain();
  const confirmed = useConfirmed({ action: "POST /config-file/put-back" });
  const [problem, setProblem] = useState("");
  const go = async () => {
    setProblem("");
    try {
      const done = await confirmed.run(() => putBack(file.data?.etag ?? ""));
      if (!done) return;
      onClose();
      toast(done.kept_as ? "The running settings are back in the file" : "The running settings are back in the file. There was no file to keep a copy of.");
      await readAgain();
    } catch (e) {
      setProblem(say(e, { config_changed: "The file changed since you looked. Nothing was written. Try once more.", config_valid: "The file is right again. There is nothing to put back.",
          not_kept: "The gateway can't write the settings it runs on as a file. Correct the file by hand.",
          copy_failed: "The gateway could not keep a copy of the broken file, so nothing was changed.",
        }),
      );
      void file.refetch();
    }
  };
  return (
    <Dialog title="Put back the running settings?" width={520} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void go();
        }}
      >
        <DialogBody>
          <p>The file gets exactly what the gateway runs on now, keys and rules included.</p>
          <ul className="flex flex-col gap-2">
            {["Nothing changes for requests. Nobody gets more or less access.", "The broken file is kept as a copy, so the hand edit is not lost."].map((text) => (
              <li key={text} className="st items-start whitespace-normal">
                <Icon name="check" size={14} className="mt-[3px] shrink-0 text-success" />
                <span>{text}</span>
              </li>
            ))}
          </ul>
          <ConfirmField c={confirmed} note="Asked every time you put settings back." autoFocus />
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
            Put them back
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}
