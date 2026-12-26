import { type FormEvent, Fragment, useState } from "react";
import { api, part } from "@/api/client";
import { isCode, say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { type Act, type Rights, useCan } from "@/api/session";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/choice";
import { Dialog, DialogBody, DialogFoot } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { Loaded } from "@/components/ui/states";
import { ConfirmField, useConfirmed } from "@/confirm";
import { toast } from "@/lib/toast";
import { list } from "@/lib/words";
import { usePeople, useReachables, useRoles } from "./data";
import { areaOf, flipRight, manager, nameIn, namesRight, type People, type Role, type Roles, roleText, sameRights } from "./model";
import { Problem } from "./parts";

const acts: { act: Act; name: string }[] = [
  { act: "see", name: "See" },
  { act: "change", name: "Change" },
  { act: "remove", name: "Remove" },
];

export function RolesTab() {
  const roles = useRoles();
  const people = usePeople();
  return (
    <Loaded what="The roles" query={roles} loading={<Card className="py-3"><span className="sk m-5 block w-1/3" style={{ height: 12 }} /></Card>}>
      {(data) => <Editor data={data} people={people.data} />}
    </Loaded>
  );
}

function Editor({ data, people }: { data: Roles; people?: People }) {
  const can = useCan();
  const change = can("people", "change");
  const [id, setId] = useState(data.roles.some((one) => one.id === manager) ? manager : (data.roles[0]?.id ?? ""));
  const [edit, setEdit] = useState<Rights | null>(null);
  const [box, setBox] = useState<"" | "new" | "save" | "remove">("");
  const role = data.roles.find((one) => one.id === id) ?? data.roles[0];
  if (!role) return null;
  const rights = edit ?? role.rights;
  const owner = role.id === "owner";
  const locked = role.built_in || !change;
  const dirty = !!edit && !sameRights(edit, role.rights);
  const has = people?.people.filter((one) => one.role === role.id) ?? [];
  const pick = (next: string) => {
    setId(next);
    setEdit(null);
  };

  return (
    <div className="rl2">
      <nav className="card p-2" aria-label="Roles">
        {data.roles.map((one) => (
          <button key={one.id} type="button" className="role" aria-pressed={one.id === role.id} onClick={() => pick(one.id)}>
            <span className="b">{one.name}</span>
            <span className="sm">{roleText(one)}</span>
          </button>
        ))}
        {change && (
          <div className="px-1 pt-2 pb-1">
            <Button small icon="plus" onClick={() => setBox("new")}>
              New role
            </Button>
          </div>
        )}
      </nav>
      <section className="card" aria-label={`Rights of ${role.name}`}>
        <div className="ch flex-wrap">
          <div className="min-w-0 flex-[1_1_200px]">
            <h2 className="[overflow-wrap:anywhere]">{role.name}</h2>
            {people && <p className="sec">{<Holders role={role} people={people} />}</p>}
          </div>
          {dirty ? (
            <>
              <Button small variant="ghost" onClick={() => setEdit(null)}>
                Undo
              </Button>
              <Button small variant="primary" onClick={() => setBox("save")}>
                Save
              </Button>
            </>
          ) : (
            !role.built_in &&
            can("people", "remove") && (
              <Button small variant="danger" onClick={() => setBox("remove")}>
                Remove
              </Button>
            )
          )}
        </div>
        <table className="t gt" aria-label={`What ${role.name} may do`}>
          <thead>
            <tr>
              <th scope="col" style={{ width: "40%" }}>
                Area
              </th>
              {acts.map((one) => (
                <th key={one.act} scope="col" style={{ width: "20%" }}>
                  {one.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.areas.map(({ area, acts: possible }) => (
              <Fragment key={area}>
                <tr>
                  <th scope="row">
                    <span className="b">{areaOf(area).name}</span>
                    {areaOf(area).about && <span className="sm dim block">{areaOf(area).about}</span>}
                  </th>
                  {acts.map(({ act: column, name: columnName }) => {
                    // an area without a look has one act of its own, drawn in the first column
                    const alone = !possible.includes("see") && column === "see" ? possible[0] : undefined;
                    const act = alone ?? column;
                    const name = alone ? `${alone[0]!.toUpperCase()}${alone.slice(1)}` : columnName;
                    return (
                      <td key={column}>
                        {possible.includes(act) ? (
                          <span className="flex items-center gap-2">
                            <Checkbox
                              checked={owner || !!rights[area]?.includes(act)}
                              disabled={locked}
                              label={`${name} ${areaOf(area).name}`}
                              onChange={() => setEdit(flipRight(rights, area, act))}
                            />
                            {alone && (
                              <span className="sm sec" aria-hidden="true">
                                {name}
                              </span>
                            )}
                          </span>
                        ) : (
                          <>
                            <span className="dim" aria-hidden="true">
                              –
                            </span>
                            <span className="vh">Not possible</span>
                          </>
                        )}
                      </td>
                    );
                  })}
                </tr>
                {possible.includes("names") && (
                  <tr>
                    <th scope="row">
                      <span className="b">{namesRight.name}</span>
                      <span className="sm dim block">{namesRight.about}</span>
                    </th>
                    <td>
                      {/* the look at the accounts has their names in it */}
                      <Checkbox
                        checked={owner || !!rights[area]?.some((act) => act === "names" || act === "see")}
                        disabled={locked || !!rights[area]?.includes("see")}
                        label={`See ${namesRight.name.toLowerCase()}`}
                        onChange={() => setEdit(flipRight(rights, area, "names"))}
                      />
                    </td>
                    {acts.slice(1).map((one) => (
                      <td key={one.act}>
                        <span className="dim" aria-hidden="true">
                          –
                        </span>
                        <span className="vh">Not possible</span>
                      </td>
                    ))}
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
        <p className="sm sec border-t border-border px-card py-3">
          {owner
            ? "The owner role always has every right, so nobody can lock everyone out."
            : role.id === manager
              ? "You choose the accounts for each person. They can only give out keys for those."
              : "Nobody sees the text of a key again after it was made, whatever their role."}
          {!owner && role.built_in && change && " This role comes with the gateway and stays as it is. A new role starts as a copy of it."}
        </p>
      </section>
      {box === "new" && (
        <NewRole
          from={role}
          onClose={() => setBox("")}
          onMade={(made) => {
            setBox("");
            pick(made);
          }}
        />
      )}
      {box === "save" && (
        <SaveRole
          role={role}
          rights={rights}
          holders={has.length}
          invited={people?.invites.filter((one) => one.kind === "invite" && one.role === role.id).length ?? 0}
          onClose={() => setBox("")}
          onDone={() => {
            setBox("");
            setEdit(null);
          }}
        />
      )}
      {box === "remove" && (
        <RemoveRole
          role={role}
          holders={has.map((one) => one.name)}
          onClose={() => setBox("")}
          onDone={() => {
            setBox("");
            pick(manager);
          }}
        />
      )}
    </div>
  );
}

const persons = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

function Holders({ role, people }: { role: Role; people: People }) {
  const accounts = useReachables();
  const has = people.people.filter((one) => one.role === role.id);
  const invited = people.invites.filter((one) => one.kind === "invite" && one.role === role.id).length;
  const only = has.length === 1 ? has[0]!.accounts : null;
  const start = has.length ? `${persons(has.length)} ${has.length === 1 ? "has" : "have"} this role` : "Nobody has this role";
  return `${start}${only ? `, for ${list(only.map((id) => nameIn(accounts.all, id)), 4)}` : ""}${invited ? `, ${invited} ${invited === 1 ? "is" : "are"} invited` : ""}`;
}

const words = {
  invalid_rights: "Give the role at least one right.",
  invalid_name: "Use a name of up to 64 characters.",
  name_in_use: "There is a role with this name already. Pick another one.",
  beyond_rights: "You can't give rights you don't have yourself.",
  built_in: "This role comes with the gateway, so it can't be changed.",
  role_in_use: "Someone still has this role, or is invited with it. Give them another one first.",
};

function NewRole({ from, onClose, onMade }: { from: Role; onClose: () => void; onMade: (id: string) => void }) {
  const readAgain = useReadAgain();
  const confirmed = useConfirmed({ action: "POST /roles" });
  const [name, setName] = useState("");
  const [wrong, setWrong] = useState({ name: "", rest: "" });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (confirmed.busy) return;
    if (!name.trim()) return setWrong({ name: "Type a name.", rest: "" });
    setWrong({ name: "", rest: "" });
    try {
      const made = await confirmed.run(() => api.post<{ id: string }>("/roles", { name: name.trim(), rights: from.rights }));
      if (!made) return;
      await readAgain("roles", "history");
      onMade(made.id);
      toast(`${name.trim()} is made. Now choose what it may do.`);
    } catch (e) {
      setWrong(isCode(e, "invalid_name", "name_in_use") ? { name: say(e, words), rest: "" } : { name: "", rest: say(e, words) });
    }
  };
  return (
    <Dialog title="New role" onClose={onClose}>
      <form onSubmit={submit}>
        <DialogBody>
          <TextField label="Name" value={name} onChange={setName} error={wrong.name} maxLength={64} autoFocus hint={`It starts as a copy of ${from.name}. You change it after this.`} />
          <ConfirmField c={confirmed} note="Asked every time you change people or roles." />
          <Problem>{wrong.rest}</Problem>
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" busy={confirmed.busy}>
            Make the role
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}

type SaveProps = { role: Role; rights: Rights; holders: number; invited: number; onClose: () => void; onDone: () => void };

function SaveRole({ role, rights, holders, invited, onClose, onDone }: SaveProps) {
  const readAgain = useReadAgain();
  const route = `/roles/${part(role.id)}`;
  const confirmed = useConfirmed({ action: `PUT ${route}` });
  const [problem, setProblem] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (confirmed.busy) return;
    setProblem("");
    try {
      if (!(await confirmed.run(() => api.put(route, { name: role.name, rights })))) return;
      await readAgain("roles", "people", "history");
      onDone();
      toast("Saved. It works at once.");
    } catch (e) {
      setProblem(say(e, words));
    }
  };
  return (
    <Dialog title={`Change what the role ${role.name} may do?`} onClose={onClose}>
      <form onSubmit={submit}>
        <DialogBody>
          <Note tone="out" title={holders || invited ? `It changes for ${persons(holders)}${invited ? `, and for ${invited} who ${invited === 1 ? "is" : "are"} invited` : ""}.` : "Nobody has this role yet."}>
            It works at once, also where they are signed in now.
          </Note>
          <ConfirmField c={confirmed} note="Asked every time you change people or roles." autoFocus />
          <Problem>{problem}</Problem>
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" busy={confirmed.busy}>
            Change the role
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}

function RemoveRole({ role, holders, onClose, onDone }: { role: Role; holders: string[]; onClose: () => void; onDone: () => void }) {
  const readAgain = useReadAgain();
  const route = `/roles/${part(role.id)}/remove`;
  const confirmed = useConfirmed({ action: `POST ${route}` });
  const [problem, setProblem] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (confirmed.busy) return;
    setProblem("");
    try {
      if (!(await confirmed.run(() => api.post(route)))) return;
      onDone();
      toast(`The role ${role.name} is removed`);
      void readAgain("roles", "history");
    } catch (e) {
      setProblem(say(e, words));
    }
  };
  return (
    <Dialog title={`Remove the role ${role.name}?`} onClose={onClose}>
      <form onSubmit={submit}>
        <DialogBody>
          {holders.length ? (
            <Note tone="look" title={`${list(holders)} still ${holders.length === 1 ? "has" : "have"} this role`}>
              Give {holders.length === 1 ? "this person" : "them"} another role first.
            </Note>
          ) : (
            <>
              <p>Nobody has this role, so nothing changes for anyone.</p>
              <ConfirmField c={confirmed} note="Asked every time you change people or roles." autoFocus />
            </>
          )}
          <Problem>{problem}</Problem>
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="remove" type="submit" busy={confirmed.busy} disabled={holders.length > 0}>
            Remove
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}
