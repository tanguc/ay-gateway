import { type ReactNode, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Segmented, Switch } from "@/components/ui/choice";
import { CopyButton, SecretBox } from "@/components/ui/copy";
import { Dialog, DialogBody, DialogFoot } from "@/components/ui/dialog";
import { Note } from "@/components/ui/note";
import { Skeleton } from "@/components/ui/skeleton";
import { say } from "@/api/errors";
import { useSetup } from "./data";
import { asTool, byHand, pasteText, setupPrompt } from "./setup";

type Props = {
  title: string;
  name: string;
  app: string;
  /** only here and in the state of who draws this, never in a store or a query */
  secret: string;
  below: string;
  /** something that did not work after the key was made */
  problem?: ReactNode;
  onClose: () => void;
};

/** A key, the one time it is shown */
export function KeySecret({ title, name, app, secret, below, problem, onClose }: Props) {
  const setup = useSetup(name, app);
  const [how, setHow] = useState<"agent" | "hand" | "tool">("agent");
  const [inPrompt, setInPrompt] = useState(false);
  const [copied, setCopied] = useState(false);
  const [asked, setAsked] = useState(false);

  // a reload would lose the key
  useEffect(() => {
    if (copied) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", stay);
    return () => removeEventListener("beforeunload", stay);
  }, [copied]);

  const prompt = setup.data && setupPrompt(app, setup.data, inPrompt ? secret : undefined);
  const tool = setup.data && asTool(app, setup.data, secret);
  const hand = setup.data && (how === "tool" && tool ? tool : byHand(app, setup.data, secret));
  return (
    <Dialog title={title} width={600} stay onClose={() => (copied || asked ? onClose() : setAsked(true))}>
      <DialogBody>
        {problem}
        <p>Copy it now. It is shown this one time, and the gateway keeps no readable copy.</p>
        <SecretBox secret={secret} onCopied={() => setCopied(true)} />
        <div className="fld">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <span className="lb">Set it up</span>
            <Segmented
              label="How to set it up"
              className="bg-background"
              value={how}
              onChange={setHow}
              items={[
                { value: "agent", label: "With an agent" },
                { value: "hand", label: "Myself" },
                ...(tool ? [{ value: "tool" as const, label: "As a tool" }] : []),
              ]}
            />
          </div>
          {!setup.data ? (
            <Note>
              {setup.isError ? (
                <span className="flex w-full flex-wrap items-center gap-3">
                  <span className="grow">The setup could not be read. {say(setup.error)}</span>
                  <Button small onClick={() => void setup.refetch()}>
                    Try again
                  </Button>
                </span>
              ) : (
                <Skeleton height={200} />
              )}
            </Note>
          ) : how === "agent" ? (
            <>
              <p className="sec">{pasteText(app)}</p>
              <Note className="flex-col gap-0! p-0!">
                <pre className="pr num" tabIndex={0} aria-label="The prompt">
                  {prompt}
                </pre>
                <div className="flex items-center gap-3 border-t border-border px-3 py-2.5 phone:flex-wrap">
                  <span className="min-w-0 grow phone:flex-1">
                    <span className="b block">Put the key in the prompt</span>
                    <span className="sm sec block">{inPrompt ? "Easier, but the agent and its AI provider see the key." : "Safer. The agent asks you to save the key yourself."}</span>
                  </span>
                  <Switch on={inPrompt} onChange={setInPrompt} label="Put the key in the prompt" />
                  <CopyButton text={prompt ?? ""} done={inPrompt ? "The prompt is copied, with the key in it" : "The prompt is copied, without the key"} onCopied={() => inPrompt && setCopied(true)}>
                    Copy prompt
                  </CopyButton>
                </div>
              </Note>
            </>
          ) : (
            <>
              <p className="sec">{hand?.text}</p>
              <Note className="flex-col gap-0! p-0!">
                <pre className="pr num max-h-none!" tabIndex={0} aria-label="Settings">
                  {hand?.lines}
                </pre>
                <div className="flex justify-end border-t border-border px-3 py-2.5">
                  <CopyButton text={hand?.lines ?? ""} onCopied={() => setCopied(true)} />
                </div>
              </Note>
            </>
          )}
          {setup.data?.only_this_machine && <p className="sm warn">This address only works on the gateway's own computer. Other machines need its name or address in the network.</p>}
        </div>
        <p className="sm sec">{below}</p>
        {asked && !copied && (
          <Note tone="look" role="alert" title="You have not copied the key">
            It can't be shown again. Copy it, or close this once more if you don't need it.
          </Note>
        )}
      </DialogBody>
      <DialogFoot>
        <Button onClick={onClose}>I saved the key</Button>
      </DialogFoot>
    </Dialog>
  );
}
