import { useEffect } from "react";
import { useTimes } from "@/lib/format";
import { Logo } from "./drawings";
import { Button } from "./ui/button";
import { CopyButton } from "./ui/copy";
import { Note } from "./ui/note";

type Props = { onRetry: () => void; lastAnswer?: number; alone?: boolean };

/** In place of everything when the gateway does not answer. Tries again every 10 seconds */
export function Down({ onRetry, lastAnswer, alone }: Props) {
  const times = useTimes();
  useEffect(() => {
    const timer = setInterval(onRetry, 10_000);
    return () => clearInterval(timer);
  }, [onRetry]);
  const card = (
    <section className="card flex flex-col items-start gap-3 px-10 py-11 phone:px-4 phone:py-7">
      <h2 className="big">The gateway doesn't answer</h2>
      <p className="max-w-[560px] text-[15px]/[22px]">
        Nothing came back from <span className="num">{location.host}</span>. While it is off, no key works. Your keys and settings are safe on its disk.
      </p>
      <div className="my-1.5">
        <Button variant="primary" onClick={onRetry}>
          Try again
        </Button>
      </div>
      <p className="sec">
        {lastAnswer ? `Last answer at ${times.moment(lastAnswer)}. ` : ""}
        This page tries again every 10 seconds.
      </p>
      <Note className="mt-2.5 flex-wrap items-center">
        <span className="sec">Or start it on its own machine</span>
        <span className="num">ay-gateway</span>
        <CopyButton text="ay-gateway" />
      </Note>
    </section>
  );
  if (!alone) return card;
  return (
    <main className="mx-auto flex max-w-[760px] flex-col gap-7 px-4 py-16">
      <Logo />
      {card}
    </main>
  );
}

/** In place of everything when the gateway does not know the name in the address. The page can't mend that */
export function WrongHost({ message }: { message: string }) {
  return (
    <main className="mx-auto flex max-w-[760px] flex-col gap-7 px-4 py-16">
      <Logo />
      <section className="card flex flex-col items-start gap-3 px-10 py-11 phone:px-4 phone:py-7" role="alert">
        <h2 className="big">The gateway does not know this address</h2>
        <p className="max-w-[560px] text-[15px]/[22px] [overflow-wrap:anywhere]">{message}</p>
        <p className="sec">
          You opened it as <span className="num">{location.host}</span>. It answers under its IP address, under localhost and under the names in its config.
        </p>
      </section>
    </main>
  );
}
