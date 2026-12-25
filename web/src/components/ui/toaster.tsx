import { closeToast, toast, toasts } from "@/lib/toast";
import { say } from "@/api/errors";
import { Icon } from "../icon";

/** Once, in the shell. Use toast() from lib/toast */
export function Toaster() {
  const now = toasts.use();
  return (
    <div role="status">
      {now && (
        <div className="toast" key={now.id}>
          <span>{now.text}</span>
          {now.undo && (
            <button
              type="button"
              className="underline underline-offset-3"
              onClick={async () => {
                closeToast();
                try {
                  await now.undo?.();
                } catch (e) {
                  toast({ text: say(e), tone: "warn" });
                }
              }}
            >
              Undo
            </button>
          )}
          <button type="button" className="flex" aria-label="Close" onClick={closeToast}>
            <Icon name="x" size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
