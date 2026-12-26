import { useEffect, useRef, useState } from "react";
import { useSearch } from "wouter";
import { type Computer, takeComputer, useComputers, waitingText } from "@/api/computers";
import { isCode, say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { Icon } from "@/components/icon";
import { Button, ButtonLink } from "@/components/ui/button";
import { Dialog, DialogBody, DialogFoot } from "@/components/ui/dialog";
import { Note } from "@/components/ui/note";
import { Failed, useSlow } from "@/components/ui/states";
import { Skeleton } from "@/components/ui/skeleton";
import { useConfirmed } from "@/confirm";
import { useNow, useTimes } from "@/lib/format";
import { toast } from "@/lib/toast";
import { Problem } from "./parts";

/** The own ones, with a way to connect another */
export function MyComputers() {
  const query = useComputers();
  const slow = useSlow(query.isPending);
  // /access/me?computers: after connecting one, below everything else about a person
  const place = useRef<HTMLDivElement>(null);
  const wanted = new URLSearchParams(useSearch()).has("computers") && !query.isPending;
  useEffect(() => {
    if (wanted) place.current?.scrollIntoView({ block: "center" });
  }, [wanted]);
  return (
    <div className="fld" ref={place}>
      <span className="lb">Computers</span>
      {query.data ? (
        <List computers={query.data} />
      ) : query.isError ? (
        <Failed what="Your computers" error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <Note>{slow ? <Skeleton width="60%" /> : <span className="h-3" />}</Note>
      )}
      <div>
        <ButtonLink small to="/access/computer">
          Connect a computer
        </ButtonLink>
      </div>
      <p className="sm sec">A computer gets a command for each key you use. It is taken away after 90 days without use.</p>
    </div>
  );
}

/** Those of somebody else */
export function ComputersOf({ person, computers, mayTake }: { person: { id: string; name: string }; computers: Computer[]; mayTake: boolean }) {
  return (
    <div className="fld">
      <span className="lb">Computers</span>
      <List computers={computers} person={person} mayTake={mayTake} />
    </div>
  );
}

function List({ computers, person, mayTake = true }: { computers: Computer[]; person?: { id: string; name: string }; mayTake?: boolean }) {
  const times = useTimes();
  const now = useNow();
  const [taking, setTaking] = useState<Computer | null>(null);
  return (
    <Note className="flex-col gap-0 p-0">
      {!computers.length && (
        <p className="sec px-3.5 py-2.5">
          {person ? "No computer" : "No computer yet. Type "}
          {!person && <span className="num">ay connect</span>}
          {!person && " on one, and its page opens here."}
        </p>
      )}
      {computers.map((one, i) => {
        const waits = waitingText(one.waiting);
        return (
          <div key={one.id} className={`flex flex-wrap items-center gap-2 px-3.5 py-2.5 ${i ? "border-t border-border" : ""}`}>
            <div className="min-w-0 flex-[1_1_150px]">
              <span className="b block [overflow-wrap:anywhere]">{one.name || "A computer without a name"}</span>
              <span className="sm sec block">{one.last_seen ? `Last seen ${times.ago(one.last_seen, now)}` : "Not seen yet"}</span>
              {waits && (
                <span className="sm mt-0.5 flex gap-1.5">
                  <Icon name="clock" size={14} className="mt-[3px]! text-warning" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">Not there yet: {waits}</span>
                </span>
              )}
            </div>
            {mayTake && (
              <Button small aria-label={`Take ${one.name} away`} onClick={() => setTaking(one)}>
                Take away
              </Button>
            )}
          </div>
        );
      })}
      {taking && <TakeAway computer={taking} person={person} onClose={() => setTaking(null)} />}
    </Note>
  );
}

function TakeAway({ computer, person, onClose }: { computer: Computer; person?: { id: string; name: string }; onClose: () => void }) {
  const readAgain = useReadAgain();
  const confirmed = useConfirmed({ title: "Take the computer away", button: "Take it away" });
  const [problem, setProblem] = useState("");
  const name = computer.name || "this computer";
  const take = async () => {
    if (confirmed.busy) return;
    setProblem("");
    try {
      if (!(await confirmed.run(() => takeComputer(computer.id, person?.id)))) return;
    } catch (e) {
      // gone already is what was asked for
      if (!isCode(e, "not_found")) return setProblem(say(e));
    }
    void readAgain("computers", "me", "people", "history");
    toast(`${name} is not connected any more`);
    onClose();
  };
  return (
    <Dialog title={`Take ${name} away?`} onClose={onClose}>
      <DialogBody>
        <p>It gets nothing new any more. To use it again, somebody connects it with a new code.</p>
        <Note tone="look" title="The keys it has go on working.">
          Is the computer lost, or somebody else's now? Then renew the keys {person ? `${person.name} uses` : "you use"} too.
        </Note>
        <Problem>{problem}</Problem>
      </DialogBody>
      <DialogFoot>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="remove" busy={confirmed.busy} onClick={take}>
          Take it away
        </Button>
      </DialogFoot>
    </Dialog>
  );
}
