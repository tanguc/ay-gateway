import { Dialog as Base } from "@base-ui/react/dialog";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { IconButton } from "./button";

type Props = {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** 480 when missing, the design also has 520 and 600 */
  width?: number;
  /** a click beside it and Escape do nothing: for a key that is shown once */
  stay?: boolean;
  /** below the title */
  sub?: ReactNode;
};

/**
 * One decision. Render it while it is open: {open && <Dialog ...>}. On a phone
 * it comes from the bottom. Put DialogBody and DialogFoot inside.
 */
export function Dialog({ title, onClose, children, width = 480, stay, sub }: Props) {
  return (
    <Base.Root open onOpenChange={(open, { reason }) => open || (stay && reason === "escape-key") || onClose()} disablePointerDismissal={stay}>
      <Base.Portal>
        <Base.Viewport className="scr">
          <Base.Popup className="dlg" style={{ width }}>
            <Head title={title} sub={sub} onClose={onClose} />
            {children}
          </Base.Popup>
        </Base.Viewport>
      </Base.Portal>
    </Base.Root>
  );
}

/** A form with many fields, from the right. From the bottom on a phone */
export function Sheet({ title, onClose, children, width = 560, stay, sub }: Props) {
  return (
    <Base.Root open onOpenChange={(open, { reason }) => open || (stay && reason === "escape-key") || onClose()} disablePointerDismissal={stay}>
      <Base.Portal>
        <Base.Viewport className="scr right">
          <Base.Popup className="sheet" style={{ width }}>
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
        {sub && <Base.Description className="sec mt-1">{sub}</Base.Description>}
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
