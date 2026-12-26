import { type FormEvent, useState } from "react";
import { api } from "@/api/client";
import { isCode, say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { Dialog, DialogBody, DialogFoot } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/field";
import { Loaded } from "@/components/ui/states";
import { ConfirmField, useConfirmed } from "@/confirm";
import { part } from "@/api/client";
import { useReachables, useRoles } from "./data";
import type { Sent } from "./link";
import { canLimit, type Invite, type Link, manager } from "./model";
import { noPicking, PickAccounts, PickRole, Problem } from "./parts";

const lasts = [
  { value: "24", label: "24 hours" },
  { value: "72", label: "3 days" },
  { value: "168", label: "7 days" },
];

// the least first, so nobody gives more by accident
const least = ["viewer", manager, "admin", "owner"];
const rank = (id: string) => (least.includes(id) ? least.indexOf(id) : 1.5);

const words = {
  invalid_name: "Use a name of up to 64 characters.",
  name_in_use: "Someone here has this name already. Pick another one.",
  beyond_rights: "You can't give rights you don't have yourself.",
  no_accounts: "Pick at least one account this person may give out.",
  no_owner: "Make the first owner before you invite others.",
  too_many: "There is no room for more people.",
  wrong_place: "The gateway has no address for this link. Look at Settings, Gateway.",
};

export function InviteDialog({ onClose, onSent }: { onClose: () => void; onSent: (sent: Sent) => void }) {
  const roles = useRoles();
  const readAgain = useReadAgain();
  const confirmed = useConfirmed({ action: "POST /invites" });
  const [name, setName] = useState("");
  const [role, setRole] = useState("viewer");
  const [accounts, setAccounts] = useState<string[]>([]);
  const [hours, setHours] = useState("24");
  const [wrong, setWrong] = useState({ name: "", rest: "" });

  const picked = roles.data?.roles.find((one) => one.id === role);
  const limited = role === manager || (canLimit(picked) && accounts.length > 0);
  // the gateway refuses an invite with accounts from a role that does not see them
  const { may } = useReachables();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (confirmed.busy) return;
    if (!name.trim()) return setWrong({ name: "Type a name.", rest: "" });
    if (role === manager && !accounts.length) return setWrong({ name: "", rest: may ? words.no_accounts : noPicking });
    setWrong({ name: "", rest: "" });
    try {
      const made = await confirmed.run(() => api.post<Link>("/invites", { name: name.trim(), role, accounts: limited ? accounts : null, hours: Number(hours) }));
      if (!made) return;
      onSent({ ...made, name: name.trim(), kind: "invite" });
      void readAgain("people", "history");
    } catch (e) {
      const text = say(e, words);
      setWrong(isCode(e, "invalid_name", "name_in_use") ? { name: text, rest: "" } : { name: "", rest: text });
    }
  };

  return (
    <Dialog title="Invite a person" width={520} onClose={onClose}>
      <form onSubmit={submit}>
        <DialogBody>
          <TextField label="Name" value={name} onChange={setName} error={wrong.name} placeholder="Lee" maxLength={64} autoFocus />
          <div className="fld">
            <span className="lb">Role</span>
            <Loaded what="The roles" query={roles}>
              {(all) => <PickRole roles={[...all.roles].sort((a, b) => rank(a.id) - rank(b.id))} value={role} onChange={setRole} />}
            </Loaded>
          </div>
          {canLimit(picked) && <PickAccounts label={role === manager ? "Accounts this person may give out" : "Only for these accounts, or for all when none is picked"} value={accounts} onChange={setAccounts} />}
          <div className="fld">
            <span className="lb">The link is good for</span>
            <Segmented label="The link is good for" value={hours} items={lasts} onChange={setHours} />
          </div>
          <ConfirmField c={confirmed} note="Asked every time you change people." />
          <Problem>{wrong.rest}</Problem>
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" busy={confirmed.busy}>
            Make the link
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}

/** The gateway keeps no link it can show again, so the old one goes and a new one comes */
export function NewLinkDialog({ invite, onClose, onSent }: { invite: Invite; onClose: () => void; onSent: (sent: Sent) => void }) {
  const readAgain = useReadAgain();
  const cancel = `/invites/${part(invite.id)}/cancel`;
  const [cancelled, setCancelled] = useState(false);
  const confirmed = useConfirmed({ action: cancelled ? "POST /invites" : [`POST ${cancel}`, "POST /invites"] });
  const [problem, setProblem] = useState("");

  const again = async (e: FormEvent) => {
    e.preventDefault();
    if (confirmed.busy) return;
    setProblem("");
    try {
      const made = await confirmed.run(async () => {
        if (!cancelled) {
          await api.post(cancel).catch((e) => {
            // it ended meanwhile
            if (!isCode(e, "not_found")) throw e;
          });
          setCancelled(true);
        }
        return api.post<Link>("/invites", { name: invite.name, role: invite.role, accounts: invite.accounts, hours: 72 });
      });
      if (made) onSent({ ...made, name: invite.name, kind: "invite" });
    } catch (e) {
      setProblem(say(e, words));
    } finally {
      void readAgain("people", "history");
    }
  };

  return (
    <Dialog title={`A new link for ${invite.name}?`} onClose={onClose}>
      <form onSubmit={again}>
        <DialogBody>
          <p>The link you sent before stops at once. The new one is good for 3 days, for the role {invite.role_name}.</p>
          <ConfirmField c={confirmed} note="Asked every time you change people." autoFocus />
          <Problem>{problem}</Problem>
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" busy={confirmed.busy}>
            Make the link
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}
