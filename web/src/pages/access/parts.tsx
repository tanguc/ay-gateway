import type { ReactNode } from "react";
import { Failed, useSlow } from "@/components/ui/states";
import { Checkbox, RadioCards } from "@/components/ui/choice";
import { SkeletonRows } from "@/components/ui/skeleton";
import { Note } from "@/components/ui/note";
import { noRight } from "@/api/errors";
import { useReachables } from "./data";
import { type Role, roleText } from "./model";

/** What the gateway answers to a request that names accounts from a role that does not see them */
export const noPicking = `Picking accounts takes the right to see them. ${noRight}`;

export function Problem({ children }: { children: string }) {
  return (
    children && (
      <p className="sm bad" role="alert">
        {children}
      </p>
    )
  );
}

type PickRoleProps = { roles: Role[]; value: string; onChange: (id: string) => void; locked?: (role: Role) => boolean };

export function PickRole({ roles, value, onChange, locked }: PickRoleProps) {
  return (
    <RadioCards
      label="Role"
      className="gap-1.5"
      value={value}
      items={roles.map((one) => ({ value: one.id, label: one.name, note: roleText(one), disabled: locked?.(one) }))}
      onChange={onChange}
    />
  );
}

/** Ticks for the accounts someone may give out */
export function PickAccounts({ value, onChange, label }: { value: string[]; onChange: (ids: string[]) => void; label: string }) {
  const accounts = useReachables();
  const slow = useSlow(accounts.isPending && accounts.may);
  let body: ReactNode;
  if (!accounts.may) body = <p className="sec p-2">{noPicking}</p>;
  else if (accounts.data) {
    body = accounts.all.length ? (
      accounts.all.map((one) => (
        <div key={one.id} className="px-2 py-1.5">
          <Checkbox checked={value.includes(one.id)} onChange={(on) => onChange(on ? [...value, one.id] : value.filter((id) => id !== one.id))}>
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <span className="b">{one.name}</span> <span className="sm sec">{one.about}</span>
            </span>
          </Checkbox>
        </div>
      ))
    ) : (
      <p className="sec p-2">No account is connected yet.</p>
    );
  } else if (accounts.isError) body = <Failed what="The accounts" error={accounts.error} onRetry={() => void accounts.refetch()} />;
  else body = slow && <SkeletonRows rows={3} />;
  return (
    <div className="fld">
      <span className="lb" id="give-out">
        {label}
      </span>
      <Note className="max-h-[264px] flex-col gap-0 overflow-y-auto p-1.5">
        <div role="group" aria-labelledby="give-out" className="contents">
          {body}
        </div>
      </Note>
    </div>
  );
}
