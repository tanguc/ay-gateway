import { Dialog as Base } from "@base-ui/react/dialog";
import { type ComponentProps, type ReactNode, type SyntheticEvent, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { IconButton } from "./button";

type Props = {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** 480 when missing, the design also has 520 and 600 */
  width?: number;
  /** a click beside it and Escape do nothing: for a key that is shown once. A sheet takes Escape until it is touched */
  stay?: boolean;
  /** below the title */
  sub?: ReactNode;
};

/**
 * What had the focus before, read while the dialog is first drawn: a field with
 * autoFocus takes the focus before the dialog itself looks, and it would come back to nothing
 */
function useOpener() {
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  return () => (opener?.isConnected && opener !== document.body ? opener : true);
}

/**
 * One decision. Render it while it is open: {open && <Dialog ...>}. On a phone
 * it comes from the bottom. Put DialogBody and DialogFoot inside.
 */
export function Dialog({ title, onClose, children, width = 480, stay, sub }: Props) {
  const opener = useOpener();
  return (
    <Base.Root open onOpenChange={(open, { reason }) => open || (stay && reason === "escape-key") || onClose()} disablePointerDismissal={stay}>
      <Base.Portal>
        <Base.Viewport className="scr">
          <Base.Popup className="dlg" style={{ width }} finalFocus={opener}>
            <Head title={title} sub={sub} onClose={onClose} />
            {children}
          </Base.Popup>
        </Base.Viewport>
      </Base.Portal>
    </Base.Root>
  );
}

/**
 * A form with many fields, from the right. From the bottom on a phone.
 * With `stay`, Escape closes it only as long as nothing in it was typed or picked
 */
export function Sheet({ title, onClose, children, width = 560, stay, sub }: Props) {
  const opener = useOpener();
  const touched = useRef(false);
  const touch = (e: SyntheticEvent) => {
    if (!(e.target as HTMLElement).closest(".dh")) touched.current = true;
  };
  return (
    <Base.Root open onOpenChange={(open, { reason }) => open || (stay && reason === "escape-key" && touched.current) || onClose()} disablePointerDismissal={stay}>
      <Base.Portal>
        <Base.Viewport className="scr right">
          <Base.Popup className="sheet" style={{ width }} finalFocus={opener} onInputCapture={touch} onClickCapture={touch}>
            <Head title={title} sub={sub} onClose={onClose} />
            {children}
          </Base.Popup>
        </Base.Viewport>
      </Base.Portal>
    </Base.Root>
  );
}

function Head({ title, sub, onClose }: Pick<Props, "title" | "sub" | "onClose">) {
  return (
    <div className="dh">
      <div className="min-w-0 grow">
        <Base.Title>{title}</Base.Title>
        {sub && <Base.Description className="sec">{sub}</Base.Description>}
      </div>
      <IconButton icon="x" label="Close" variant="ghost" small onClick={onClose} />
    </div>
  );
}

export function DialogBody({ className, ...rest }: ComponentProps<"div">) {
  return <div className={cn("db", className)} {...rest} />;
}

/** Cancel first, then the button that does it */
export function DialogFoot({ className, ...rest }: ComponentProps<"div">) {
  return <div className={cn("df", className)} {...rest} />;
}
