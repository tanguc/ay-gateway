import { Button } from "@/components/ui/button";
import { SecretBox } from "@/components/ui/copy";
import { Dialog, DialogBody, DialogFoot } from "@/components/ui/dialog";
import { span, useNow } from "@/lib/format";
import type { Link } from "./model";

export type Sent = Link & { name: string; kind: "invite" | "password" };

/** The link is only in the state of the page that made it, and gone when this closes */
export function LinkDialog({ sent, onClose }: { sent: Sent; onClose: () => void }) {
  const left = (Date.parse(sent.expires) - useNow().getTime()) / 1000;
  const hours = Math.round(left / 3600);
  const time = left < 5400 ? span(left) : hours <= 24 ? `${hours} hours` : `${Math.round(hours / 24)} days`;
  const local = /^https?:\/\/(localhost|127\.|\[::1\])/.test(sent.link);
  return (
    <Dialog title={`Send this link to ${sent.name}`} width={520} stay onClose={onClose}>
      <DialogBody>
        <SecretBox secret={sent.link} button="Copy link" />
        <p className="sec">
          {sent.kind === "invite" ? `With it, ${sent.name} chooses a password. The user name is ${sent.name}.` : `With it, ${sent.name} sets a new password. The old one works until then.`} It works once, for{" "}
          {time}, {local ? "and only on the gateway's own computer, because the gateway has no address for other devices yet." : "on any device that reaches this address."}
        </p>
      </DialogBody>
      <DialogFoot>
        <Button onClick={onClose}>Done</Button>
      </DialogFoot>
    </Dialog>
  );
}
