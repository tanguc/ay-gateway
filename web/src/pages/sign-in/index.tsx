import { type FormEvent, type ReactNode, useCallback, useEffect, useState } from "react";
import { askedCode } from "@/api/computers";
import { type Entry, finishLink, type JoinInfo, makeFirstOwner, readEntry, readLink, signIn, signInWithKey } from "@/api/entry";
import { isCode, say } from "@/api/errors";
import { begin, end, hold, knownName, session, type SignInAnswer } from "@/api/session";
import { Logo } from "@/components/drawings";
import { Button, TextButton } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { TextField } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { ConfirmHost, useConfirmed } from "@/confirm";
import { span } from "@/lib/format";
import { KeyHelp, usualPlace } from "./key-help";
import "./sign-in.css";

type Props = { link: string; onLinkDone: () => void; ended: boolean };

/** Everything in front of the back office: signing in, the first start, and one-time links */
export default function SignIn({ link, onLinkDone, ended }: Props) {
  useEffect(() => {
    document.title = "Sign in - ay-gateway";
  }, []);
  return (
    <>
      <main className="sign min-h-dvh">
        <Logo />
        <section className="sgp">{link ? <Join link={link} onDone={onLinkDone} /> : <Door ended={ended} />}</section>
      </main>
      <ConfirmHost />
    </>
  );
}

const blocked: Record<string, [string, string]> = {
  no_owner: ["No owner has a password yet", "Sign in on the machine itself with the admin key, and set a password there first."],
  no_https: ["There is no https yet", "Without it, others on the way could read your password."],
  no_address: ["The gateway has no address yet", "Set it in Settings, on the machine itself."],
  people_damaged: ["The file with the people is damaged", "To stay safe, nobody gets in from outside. The admin key still works on the machine itself."],
  not_allowed: ["The gateway only opens on its own machine", "An owner can open it to other devices in Settings."],
};

function Door({ ended }: { ended: boolean }) {
  const [entry, setEntry] = useState<Entry | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [view, setView] = useState<"in" | "forgot">("in");
  const [first, setFirst] = useState<SignInAnswer | null>(null);
  const read = useCallback(() => {
    setProblem(null);
    readEntry().then(setEntry, setProblem);
  }, []);
  useEffect(read, [read]);

  if (isCode(problem, "unreachable")) return <Gone onRetry={read} />;
  if (problem) {
    const code = isCode(problem, ...Object.keys(blocked)) ? problem.code : "";
    const [title, text] = blocked[code] ?? ["This did not work", say(problem)];
    return (
      <>
        <Head>Not open from here</Head>
        <Note tone="look" title={title}>
          {text}
        </Note>
        <p className="sec">Until then, the back office opens only on the machine the gateway runs on.</p>
      </>
    );
  }
  if (!entry) return null;
  if (first) return <Owner answer={first} onBack={() => (setFirst(null), setEntry(null), read())} />;
  if (!entry.people && !entry.damaged) return <FirstStart system={entry.system} onKey={setFirst} />;
  if (view === "forgot") return <Forgot onBack={() => setView("in")} />;
  return <Form entry={entry} ended={ended} onForgot={() => setView("forgot")} />;
}

function Head({ children }: { children: ReactNode }) {
  return <h1 className="text-[34px]/[38px]">{children}</h1>;
}

function Gone({ onRetry }: { onRetry: () => void }) {
  useEffect(() => {
    const timer = setInterval(onRetry, 10_000);
    return () => clearInterval(timer);
  }, [onRetry]);
  return (
    <>
      <Head>The gateway doesn't answer</Head>
      <p>
        Nothing came back from <span className="num">{location.host}</span>. This page tries again every 10 seconds.
      </p>
      <Go onClick={onRetry}>Try again</Go>
    </>
  );
}

function Go({ children, busy, onClick }: { children: ReactNode; busy?: boolean; onClick?: () => void }) {
  return (
    <Button variant="primary" type={onClick ? "button" : "submit"} className="h-12 text-[16px]" busy={busy} onClick={onClick}>
      {children}
    </Button>
  );
}

/** Runs a form once at a time and keeps what went wrong */
function useSubmit(work: () => Promise<unknown>, own?: Record<string, string>) {
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setWrong("");
    try {
      await work();
    } catch (e) {
      setWrong(say(e, own));
    } finally {
      setBusy(false);
    }
  };
  return { busy, wrong, setWrong, submit };
}

function Wrong({ text }: { text: string }) {
  return text ? (
    <p className="sm bad" role="alert">
      {text}
    </p>
  ) : null;
}

type SecretProps = { label: string; value: string; onChange: (text: string) => void; auto?: string; hint?: string; focus?: boolean; bad?: boolean };

function Secret({ label, value, onChange, auto = "off", hint, focus, bad }: SecretProps) {
  return (
    <TextField
      label={label}
      hint={hint}
      type="password"
      autoComplete={auto}
      value={value}
      onChange={onChange}
      inputClass="num h-11"
      autoFocus={focus}
      aria-invalid={bad || undefined}
    />
  );
}

function Form({ entry, ended, onForgot }: { entry: Entry; ended: boolean; onForgot: () => void }) {
  const computer = !!askedCode.use();
  const [way, setWay] = useState<"password" | "key">(entry.damaged || !entry.people ? "key" : "password");
  const both = entry.people && entry.admin_key && !entry.damaged;
  const usual = usualPlace(entry.places, location.href);
  return (
    <>
      <Head>Sign in</Head>
      {computer && (
        <Note tone="look" title="A computer wants to connect" role="status">
          Sign in with your name and password, then you see which one it is.
        </Note>
      )}
      {ended && !computer && (
        <Note tone="soon" role="status">
          Your session has ended. After signing in you come back to this page.
        </Note>
      )}
      {usual && !entry.damaged && (
        <Note tone="look" title="This gateway has its own address">
          You may be signed in there already:{" "}
          <a className="b underline [overflow-wrap:anywhere]" href={usual + location.pathname + location.search + location.hash}>
            {new URL(usual).host}
          </a>
        </Note>
      )}
      {entry.damaged && (
        <Note tone="look" title="The people can't be read">
          Only the admin key works until this is fixed, on the gateway's own computer.
        </Note>
      )}
      {both && (
        <Segmented
          label="How to sign in"
          className="bg-background *:h-[34px] *:flex-1"
          value={way}
          onChange={setWay}
          items={[
            { value: "password", label: "Name and password" },
            { value: "key", label: "Admin key" },
          ]}
        />
      )}
      {way === "password" ? <ByPassword entry={entry} onForgot={onForgot} /> : <ByKey system={entry.system} />}
    </>
  );
}

function ByPassword({ entry, onForgot }: { entry: Entry; onForgot: () => void }) {
  // a new tab signs in again: the name is there, and typing starts at the password
  const [name, setName] = useState(knownName);
  const [named] = useState(() => !!knownName());
  const [password, setPassword] = useState("");
  const { busy, wrong, setWrong, submit } = useSubmit(async () => begin(await signIn(name.trim(), password)), {
    wrong_password: "The user name or the password is wrong. After 5 wrong tries, this device waits 30 minutes.",
    password_missing: "Type your user name and your password.",
  });
  return (
    <form className="contents" onSubmit={submit}>
      <TextField label="User name" value={name} onChange={(text) => (setName(text), setWrong(""))} autoComplete="username" autoCapitalize="none" spellCheck={false} inputClass="h-11" autoFocus={!named} />
      <Secret label="Password" auto="current-password" value={password} onChange={(text) => (setPassword(text), setWrong(""))} bad={!!wrong} focus={named} />
      <Wrong text={wrong} />
      <Go busy={busy}>Sign in</Go>
      {entry.without_password && <p className="sm sec">You used a passkey before? Ask an owner for a link to set a password.</p>}
      <div className="border-t border-border pt-3.5">
        <TextButton onClick={onForgot}>
          I forgot my password
        </TextButton>
      </div>
    </form>
  );
}

function ByKey({ system }: { system?: string }) {
  const [key, setKey] = useState("");
  const { busy, wrong, setWrong, submit } = useSubmit(async () => begin(await signInWithKey(key.trim())));
  return (
    <form className="contents" onSubmit={submit}>
      <KeyHelp system={system} />
      <Secret label="Admin key" value={key} onChange={(text) => (setKey(text), setWrong(""))} bad={!!wrong} focus />
      <Wrong text={wrong} />
      <Go busy={busy}>Sign in</Go>
      <p className="sm sec">It always works on the gateway's own computer, also when every password is forgotten.</p>
    </form>
  );
}

function Forgot({ onBack }: { onBack: () => void }) {
  return (
    <>
      <Head>A new password</Head>
      <p>Ask an owner for a link. You then set a new password yourself, and nobody else sees it.</p>
      <p className="sec">You are the only owner? Sign in with the admin key on the gateway's own computer. Then open your name in Access and make a link for a new password.</p>
      <TextButton className="sec self-start" onClick={onBack}>
        Back
      </TextButton>
    </>
  );
}

function FirstStart({ system, onKey }: { system?: string; onKey: (answer: SignInAnswer) => void }) {
  const [key, setKey] = useState("");
  const { busy, wrong, setWrong, submit } = useSubmit(async () => onKey(await signInWithKey(key.trim())));
  return (
    <form className="contents" onSubmit={submit}>
      <Head>Start your gateway</Head>
      <p className="sec">Sign in once with the admin key. Then you choose a user name and a password.</p>
      <KeyHelp system={system} />
      <Secret label="Admin key" value={key} onChange={(text) => (setKey(text), setWrong(""))} bad={!!wrong} focus />
      <Wrong text={wrong} />
      <Go busy={busy}>Next</Go>
      <p className="sm dim">Step 1 of 2</p>
    </form>
  );
}

const ownerWords = { invalid_name: "Use a name of up to 64 characters." };

function Owner({ answer, onBack }: { answer: SignInAnswer; onBack: () => void }) {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const confirmed = useConfirmed({ title: "The admin key once more" });
  const { busy, wrong, setWrong, submit } = useSubmit(async () => {
    // the gateway asks for the admin key before it looks at the password
    if (!name.trim()) return setWrong("Choose a user name.");
    if ([...password].length < 12) return setWrong("At least 12 characters, and 256 at most. A sentence is fine.");
    // the session of the admin key makes the first owner, whose session takes its place
    hold(answer);
    try {
      const owner = await confirmed.run(() => makeFirstOwner(name.trim(), password));
      if (owner) begin(owner);
    } catch (e) {
      // a gateway that keeps no people only has the admin key
      if (isCode(e, "people_off")) return begin(answer);
      // someone else was first, or the admin key was replaced meanwhile
      if (isCode(e, "people_there", "signed_out")) return (end(false, false), onBack());
      throw e;
    }
  }, ownerWords);
  return (
    <form className="contents" onSubmit={submit}>
      <Head>You are the owner</Head>
      <TextField label="User name" value={name} onChange={setName} autoComplete="username" autoCapitalize="none" spellCheck={false} inputClass="h-11" autoFocus />
      <Secret label="Password" auto="new-password" hint="At least 12 characters. A sentence is fine." value={password} onChange={setPassword} />
      <Wrong text={wrong} />
      <Go busy={busy}>Save and start</Go>
      <p className="sm sec">Keep the admin key in a safe place. It lets you in on this computer when you forget the password.</p>
      <p className="sm dim">Step 2 of 2</p>
    </form>
  );
}

function Join({ link, onDone }: { link: string; onDone: () => void }) {
  const [info, setInfo] = useState<JoinInfo | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [password, setPassword] = useState("");
  const read = useCallback(() => {
    setProblem(null);
    readLink(link).then(setInfo, setProblem);
  }, [link]);
  useEffect(read, [read]);
  const { busy, wrong, setWrong, submit } = useSubmit(async () => {
    try {
      begin(await finishLink(link, password));
      onDone();
    } catch (e) {
      if (isCode(e, "link_over")) setProblem(e);
      else throw e;
    }
  });

  if (isCode(problem, "unreachable")) return <Gone onRetry={read} />;
  if (isCode(problem, "link_over")) {
    return (
      <>
        <Head>This link has ended</Head>
        <p className="sec">Its time is over, or someone used it before. Ask an owner for a new one.</p>
        <TextButton
          className="sec self-start"
          onClick={() => {
            onDone();
            if (session.get().state !== "in") end(false, false);
          }}
        >
          Go to the sign-in
        </TextButton>
      </>
    );
  }
  if (problem) {
    return (
      <>
        <Head>This did not work</Head>
        <Wrong text={say(problem)} />
        <Go onClick={read}>Try again</Go>
      </>
    );
  }
  if (!info) return null;
  const left = span((Date.parse(info.expires) - Date.now()) / 1000);
  const secret = (label: string) => (
    <>
      <input type="text" name="username" autoComplete="username" value={info.name} readOnly hidden />
      <Secret
        label={label}
        auto="new-password"
        hint="At least 12 characters. A sentence is fine."
        value={password}
        onChange={(text) => (setPassword(text), setWrong(""))}
        bad={!!wrong}
        focus
      />
      <Wrong text={wrong} />
      <Go busy={busy}>Save and sign in</Go>
    </>
  );
  if (info.kind === "password") {
    return (
      <form className="contents" onSubmit={submit}>
        <Head>New password for {info.name}</Head>
        {secret("New password")}
        <p className="sm sec">
          This link works once and ends in {left}. Other devices of {info.name} are signed out, and computers have to connect again.
        </p>
      </form>
    );
  }
  return (
    <form className="contents" onSubmit={submit}>
      <Head>Welcome, {info.name}</Head>
      <dl>
        <Line name="Gateway">
          <span className="num">{location.host}</span>
        </Line>
        <Line name="Your role">{info.role_name}</Line>
        <Line name="User name">{info.name}</Line>
      </dl>
      {secret("Password")}
      <p className="sm sec">You use this name and password on every device.</p>
    </form>
  );
}

function Line({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 py-1">
      <dt className="dim w-[72px]">{name}</dt>
      <dd className="min-w-0 [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}
