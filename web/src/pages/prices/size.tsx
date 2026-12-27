import { useState } from "react";
import { Button } from "@/components/ui/button";
import { RadioCards } from "@/components/ui/choice";
import { DialogBody, DialogFoot, Dialog } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/field";
import { tokens } from "@/lib/format";
import type { Size } from "./data";
import { sizeText } from "./list";
import { type Ready, sizes, typed } from "./logic";

export const sizeNames: Record<Ready | "own", { title: string; inText: string }> = {
  short: { title: "A short talk", inText: "a short talk" },
  day: { title: "A day of work", inText: "a day of work" },
  long: { title: "A long project", inText: "a long project" },
  own: { title: "Own numbers", inText: "your own numbers" },
};

type Props = { ready: Ready | "own"; size: Size; onPick: (size: string) => void; onClose: () => void };

export function SizeDialog({ ready, size, onPick, onClose }: Props) {
  const [pick, setPick] = useState(ready);
  // whole numbers when 340k would lose some of it
  const start = (n: number) => (typed(tokens(n)) === n ? tokens(n) : String(n));
  const [text, setText] = useState({ new: start(size.new), reread: start(size.reread), written: start(size.written) });
  const [tried, setTried] = useState(false);
  const n = { new: typed(text.new), reread: typed(text.reread), written: typed(text.written) };
  const empty = n.new === 0 && n.reread === 0 && n.written === 0;
  const wrong = Object.values(n).includes(null) || empty;
  const use = () => {
    if (pick !== "own") return onPick(pick === "day" ? "" : pick);
    if (wrong) return setTried(true);
    onPick(`${n.new}-${n.reread}-${n.written}`);
  };
  const field = (name: keyof Size, label: string) => (
    <TextField label={label} inputClass="num" value={text[name]} error={tried && n[name] === null ? "Like 40M or 300k" : undefined} onChange={(to) => setText({ ...text, [name]: to })} />
  );
  return (
    <Dialog title="How big is a session?" sub="Every offer is compared with this many tokens." onClose={onClose}>
      <form
        className="contents"
        onSubmit={(e) => {
          e.preventDefault();
          use();
        }}
      >
        <DialogBody>
          <RadioCards
            label="Size"
            value={pick}
            items={(["short", "day", "long", "own"] as const).map((one) => ({ value: one, label: sizeNames[one].title, note: one === "own" ? "Type them below" : sizeText(sizes[one]) }))}
            onChange={setPick}
          />
          {pick === "own" && (
            <div className="own">
              {field("new", "New")}
              {field("reread", "Re-read")}
              {field("written", "Written")}
            </div>
          )}
          {pick === "own" && tried && empty && (
            <p className="sm bad" role="alert">
              A session has at least one token.
            </p>
          )}
          <p className="sm sec">Re-read is text the model has seen before. A long session sends it again with every step, so it is most of the tokens.</p>
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit">
            Use this size
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}
