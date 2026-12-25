import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogFoot } from "@/components/ui/dialog";

/** What a person does on the machine of the gateway */
function Guide({ title, children, steps, extra, onClose }: { title: string; children?: ReactNode; steps: ReactNode[]; extra?: ReactNode; onClose: () => void }) {
  return (
    <Dialog title={title} onClose={onClose}>
      <DialogBody>
        {children}
        <div>
          <h3 className="mb-1">How</h3>
          <p>On the machine the gateway runs on:</p>
          <ol className="mt-1.5 flex flex-col gap-1.5">
            {steps.map((one, i) => (
              <li key={i} className="flex gap-1.5">
                <span aria-hidden="true">{i + 1}.</span>
                <span className="min-w-0">{one}</span>
              </li>
            ))}
          </ol>
        </div>
      </DialogBody>
      <DialogFoot>
        {extra}
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      </DialogFoot>
    </Dialog>
  );
}

export function UpdateGuide({ version, onClose }: { version: string; onClose: () => void }) {
  return (
    <Guide
      title="How to update"
      onClose={onClose}
      steps={["Get the new version the way you installed this one.", "Restart the gateway.", "Come back here. Version then says the new one."]}
      extra={
        <a className="btn" href="https://github.com/tanguc/ay-gateway/releases" target="_blank" rel="noreferrer">
          Release notes
        </a>
      }
    >
      <p>You run {version}. The gateway does not look for new versions and does not update itself.</p>
    </Guide>
  );
}
