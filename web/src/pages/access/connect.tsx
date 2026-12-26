import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { askedCode, askingComputer, codeFrom, connectComputer } from "@/api/computers";
import { isCode, say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { commandOf, useKeys } from "@/api/keys";
import { session, useCan, useMe } from "@/api/session";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TextField } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { SkeletonRows } from "@/components/ui/skeleton";
import { Failed, State, useSlow } from "@/components/ui/states";
import { Tag } from "@/components/ui/status";
import { ConfirmField, useConfirmed } from "@/confirm";
import { signOut } from "@/lib/sign-out";
import { Page } from "@/shell/page";
import { Problem } from "./parts";

type Step = { at: "code"; over?: boolean } | { at: "look" } | { at: "failed"; error: unknown } | { at: "yes"; name: string } | { at: "done"; name: string };

/** Where a person says yes to a computer that typed `ay connect` */
export function ConnectComputer() {
  const me = useMe()?.person;
  let body: ReactNode = <Steps />;
  if (!me) {
    body = (
      <State icon="person" title="Sign in as yourself first" action={<Button onClick={signOut}>Sign in with a name</Button>}>
        A computer gets the keys of one person, and the admin key belongs to nobody.
      </State>
    );
  }
  return (
    <Page title="Connect a computer" sub="It then gets a command for each key you use, by itself." back={me && { to: "/access/me", label: "You" }}>
      <Card label="Connect a computer" className="max-w-[560px]">
        {body}
      </Card>
    </Page>
  );
}

function Steps() {
  const asked = askedCode.use();
  const [code, setCode] = useState(asked);
  const [step, setStep] = useState<Step>(asked ? { at: "look" } : { at: "code" });
  const slow = useSlow(step.at === "look");
  const now = useRef("");

  const look = useCallback(async (next: string) => {
    now.current = next;
    setCode(next);
    setStep({ at: "look" });
    let found: Step;
    try {
      found = { at: "yes", name: (await askingComputer(next)).name };
    } catch (error) {
      found = isCode(error, "code_over", "not_found") ? { at: "code", over: true } : { at: "failed", error };
    }
    // another code came meanwhile
    if (now.current === next) setStep(found);
  }, []);

  // from the address, also when the link is opened again in this tab
  useEffect(() => {
    if (asked) void look(asked);
  }, [asked, look]);

  // it waits for a sign-in, and for nothing after that
  useEffect(() => () => void (session.get().state === "in" && askedCode.set("")), []);

  const other = (over = false) => {
    now.current = "";
    askedCode.set("");
    setCode("");
    setStep({ at: "code", over });
  };

  if (step.at === "code") return <TypeCode over={step.over} onCode={look} />;
  if (step.at === "look") return slow ? <SkeletonRows rows={3} /> : <div className="min-h-[180px]" role="status" aria-label="Looking for the computer" />;
  if (step.at === "failed") return <Failed what="This code" error={step.error} onRetry={() => void look(code)} />;
  if (step.at === "yes") return <SayYes key={code} code={code} name={step.name} onOver={() => other(true)} onOther={() => other()} onDone={() => (askedCode.set(""), setStep({ at: "done", name: step.name }))} />;
  return (
    <State
      icon="check"
      title={`${step.name} is connected`}
      action={
        <div className="flex flex-wrap gap-2">
          <ButtonLink to="/access/me?computers">Show your computers</ButtonLink>
          <Button variant="ghost" onClick={() => other()}>
            Connect another one
          </Button>
        </div>
      }
    >
      Go back to it. Your commands are there in a minute, and new ones come by themselves.
    </State>
  );
}

function TypeCode({ over, onCode }: { over?: boolean; onCode: (code: string) => void }) {
  const [text, setText] = useState("");
  const [wrong, setWrong] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const code = codeFrom(text);
    if (code) onCode(code);
    else setWrong("A code has 8 letters and digits, like ABCD-EFGH.");
  };
  return (
    <form className="pad flex flex-col gap-4" onSubmit={submit}>
      {over && (
        <Note tone="out" role="alert" title="This code is over">
          A code works once, for 10 minutes. Type <span className="num">ay connect</span> on the computer again to get another one.
        </Note>
      )}
      <TextField
        label="Code"
        placeholder="ABCD-EFGH"
        hint={
          <>
            Type <span className="num">ay connect</span> on the computer. It shows you the code.
          </>
        }
        value={text}
        onChange={(next) => {
          setText(next);
          setWrong("");
        }}
        error={wrong}
        inputClass="num h-11 text-[17px] uppercase placeholder:normal-case"
        spellCheck={false}
        autoCapitalize="characters"
        maxLength={20}
        autoFocus
      />
      <Button variant="primary" type="submit" className="self-start">
        Next
      </Button>
    </form>
  );
}

type YesProps = { code: string; name: string; onOver: () => void; onOther: () => void; onDone: () => void };

function SayYes({ code, name, onOver, onOther, onDone }: YesProps) {
  const readAgain = useReadAgain();
  const confirmed = useConfirmed({ action: "POST /me/devices" });
  const [problem, setProblem] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (confirmed.busy) return;
    setProblem("");
    try {
      if (!(await confirmed.run(() => connectComputer(code)))) return;
      onDone();
      void readAgain("computers", "me", "people", "history");
    } catch (e) {
      if (isCode(e, "code_over", "not_found")) return onOver();
      setProblem(say(e));
    }
  };
  return (
    <form className="pad flex flex-col gap-4" onSubmit={submit}>
      <div className="flex flex-col gap-1">
        <h2 className="[overflow-wrap:anywhere]">{name} wants to connect</h2>
        <p className="sec">
          It has to show the same code: <span className="num b text-foreground">{code}</span>
        </p>
      </div>
      <Gets />
      <Note tone="look" title="Did you type ay connect there yourself?">
        If not, close this page. Whoever has that computer could use your keys.
      </Note>
      <ConfirmField c={confirmed} note="Asked every time a computer connects." autoFocus />
      <Problem>{problem}</Problem>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" type="submit" busy={confirmed.busy}>
          Connect it
        </Button>
        <Button variant="ghost" onClick={onOther}>
          Another code
        </Button>
      </div>
    </form>
  );
}

/** What the computer has after a yes */
function Gets() {
  const me = useMe()?.person;
  const may = useCan()("keys");
  const keys = useKeys(may);
  const mine = keys.data?.consumers.filter((one) => one.users?.some((user) => user.id === me?.id)).map((one) => one.name);
  return (
    <div className="flex flex-col gap-2">
      <p>{mine?.length ? "It gets these commands, and those of keys you use later:" : mine ? "You use no key yet. It gets a command as soon as you do." : "It gets a command for each key you use, now and later."}</p>
      {!!mine?.length && (
        <div className="flex flex-wrap gap-1.5">
          {mine.map((one) => (
            <Tag key={one} className="num h-auto min-h-[22px] max-w-full whitespace-normal [overflow-wrap:anywhere]">
              {commandOf(one)}
            </Tag>
          ))}
        </div>
      )}
    </div>
  );
}
