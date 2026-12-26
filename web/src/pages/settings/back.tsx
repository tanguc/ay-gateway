import { type FormEvent, useState } from "react";
import { api, part } from "@/api/client";
import { isCode, say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { useNoOwner } from "@/api/session";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogFoot } from "@/components/ui/dialog";
import { Note } from "@/components/ui/note";
import { Loaded, State } from "@/components/ui/states";
import { ConfirmField, useConfirmed } from "@/confirm";
import { cn } from "@/lib/cn";
import { plural, type Times, useNow, useTimes } from "@/lib/format";
import { toast } from "@/lib/toast";
import { deed, whoOf } from "../history/words";
import { useMayGoBack, usePreview, useVersions } from "./data";
import { type Change, changeText, followText, pathName, type Version } from "./model";

/** 12 December, 20:12 */
export const versionName = (at: string, times: Times, now: Date) => {
  const year = times.dayKey(at).slice(0, 4);
  return `${times.longDate(at)}${year === times.dayKey(now).slice(0, 4) ? "" : ` ${year}`}, ${times.clock(at)}`;
};

/** "Alex changed how accounts take turns" */
export const changedBy = (by: Change | null | undefined) => (by ? `${whoOf(by)}${by.with_ai ? "," : ""} ${deed(by).text}` : "Changed in the config file, or before the gateway kept count");

type Props = { version: Version; onClose: () => void; onDamaged: () => void };

export function BackDialog({ version, onClose, onDamaged }: Props) {
  const times = useTimes();
  const now = useNow();
  const may = useMayGoBack();
  const readAgain = useReadAgain();
  const preview = usePreview(version.id);
  const versions = useVersions();
  const route = `/config-versions/${part(version.id)}/restore`;
  const confirmed = useConfirmed({ action: `POST ${route}` });
  const [stale, setStale] = useState(false);
  const [problem, setProblem] = useState("");
  // the gateway said so at the restore: the version changed, or the page is older than the rule
  const [refused, setRefused] = useState<string[] | null>(null);
  const noOwner = useNoOwner();
  const name = versionName(version.time, times, now);
  const damaged = isCode(preview.error, "version_damaged");

  const go = async (e: FormEvent) => {
    e.preventDefault();
    if (confirmed.busy || preview.isFetching || !preview.data) return;
    setProblem("");
    try {
      if (!(await confirmed.run(() => api.post(route, { etag: preview.data!.etag })))) return;
      onClose();
      toast(`The settings of ${name} are in use`);
      void readAgain();
    } catch (e) {
      if (isCode(e, "config_changed")) {
        await Promise.all([preview.refetch(), versions.refetch()]);
        setStale(true);
        return;
      }
      if (isCode(e, "version_damaged")) onDamaged();
      if (isCode(e, "owner_only")) return setRefused(Array.isArray(e.data.paths) ? e.data.paths.filter((one): one is string => typeof one === "string") : []);
      setProblem(
        say(e, {
          account_lost_its_group: "An account in there would lose its group, and keys could then reach more than they should. Nothing was changed.",
          not_applied: "The gateway did not take these settings, so it keeps the ones it has. Its log says why.",
          not_found: "This version is gone. The gateway keeps the last 10.",
          no_history: "This gateway keeps no earlier settings.",
          nothing_to_change: "The settings in use are the same as these already.",
        }),
      );
    }
  };

  const newest = versions.data?.versions.find((one) => one.current) ?? versions.data?.versions[0];
  const moves = refused ?? preview.data?.owner_only ?? [];
  const forOwners = !!refused || (noOwner && moves.length > 0);
  return (
    <Dialog title={`Go back to ${name}?`} width={540} onClose={onClose}>
      <form onSubmit={go}>
        <DialogBody>
          {damaged ? (
            <Note tone="out" title="This version can't be read">
              Its copy on the gateway is damaged, so you can't go back to it.
            </Note>
          ) : (
            <Loaded what="This version" query={preview}>
              {(data) => (
                <>
                  {stale && (
                    <Note tone="look" role="alert" title="Settings changed since you opened this">
                      {newest?.changed_by && `${changedBy(newest.changed_by)}, ${times.ago(newest.time, now)}. `}The list below is new. Read it again before you go back.
                    </Note>
                  )}
                  {data.changes.length ? (
                    <div className="fld">
                      <span className="lb">What changes</span>
                      <Note className="max-h-[300px] flex-col gap-0 overflow-y-auto p-0">
                        {data.changes.map((one, i) => (
                          <div key={`${one.path} ${one.change}`} className={cn("px-3.5 py-2.5", i > 0 && "border-t border-border")}>
                            <p className="b">{pathName(one.path)}</p>
                            <p className="sec">{changeText(one)}</p>
                            {pathName(one.path) !== one.path && <p className="num dim text-[12px] [overflow-wrap:anywhere]">{one.path.replace(/\[\]$/, "")}</p>}
                          </div>
                        ))}
                        {!!data.not_shown && <p className="sec border-t border-border px-3.5 py-2.5">And {plural(data.not_shown, "more change")}</p>}
                      </Note>
                    </div>
                  ) : (
                    <State icon="check" title="Nothing would change" className="!px-0 !py-2">
                      The settings in use are the same as these.
                    </State>
                  )}
                  {data.widens.length > 0 && (
                    <Note tone="out" title="This opens up access.">
                      {data.widens.map((one) => (
                        <p key={one}>{`${one[0]?.toUpperCase() ?? ""}${one.slice(1)}${/[.!?]$/.test(one) ? "" : "."}`}</p>
                      ))}
                    </Note>
                  )}
                  {!!data.follows?.length && !data.refused && (
                    <Note title="Keys and pools keep their accounts">
                      An account gets the id it had then, and what names it goes along{followText(data.follows) && `: ${followText(data.follows)}`}.
                    </Note>
                  )}
                  {moves.length > 0 && !data.refused && (
                    <Note tone={forOwners ? "out" : "look"} role={forOwners ? "alert" : undefined} title={forOwners ? "Only an owner can go back to this version" : "This changes where keys, requests or questions go"}>
                      <p>
                        {forOwners
                          ? "It changes where provider keys and requests go (an address, a proxy or headers), what the gateway fetches on its own (model lists, the plugin store), or an account Ask AI answers through. These lines differ:"
                          : "An address, a proxy, headers, something the gateway fetches on its own or an account Ask AI answers through differ in these lines. Keys, requests and questions follow them."}
                      </p>
                      {moves.map((one) => (
                        <p key={one} className="num text-[12px] [overflow-wrap:anywhere]">
                          {one}
                        </p>
                      ))}
                    </Note>
                  )}
                  {forOwners && !moves.length && !data.refused && (
                    <Note tone="out" role="alert" title="Only an owner can go back to this version">
                      It changes where provider keys and requests go, what the gateway fetches on its own, or an account Ask AI answers through.
                    </Note>
                  )}
                  {data.refused ? (
                    <Note tone="out" role="alert" title="The gateway would not take this version">
                      {data.refused.message}
                    </Note>
                  ) : (
                    data.changes.length > 0 &&
                    !forOwners && (
                      <>
                        <p className="sm sec">Keys, access rules, people, the admin key and the address stay as they are. The version you have now is kept too.</p>
                        {may ? <ConfirmField c={confirmed} note="Asked every time you go back." /> : <Note>Your role can look at this, but not go back. That needs the rights to change settings, accounts and routing.</Note>}
                      </>
                    )
                  )}
                </>
              )}
            </Loaded>
          )}
          {problem && (
            <p className="sm bad" role="alert">
              {problem}
            </p>
          )}
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            {may && !damaged && !preview.data?.refused && !forOwners ? "Cancel" : "Close"}
          </Button>
          {may && !damaged && !forOwners && !!preview.data?.changes.length && !preview.data.refused && (
            <Button variant="primary" type="submit" busy={confirmed.busy || preview.isFetching}>
              Go back
            </Button>
          )}
        </DialogFoot>
      </form>
    </Dialog>
  );
}
