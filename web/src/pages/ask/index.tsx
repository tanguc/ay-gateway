import { useMe } from "@/api/session";
import { IconButton } from "@/components/ui/button";
import type { Ask } from "@/shell/state";

/** The Ask AI panel. The shell gives it its place and the first question */
export default function AskPanel({ onClose }: { ask: Ask; onClose: () => void }) {
  useMe();
  return (
    <aside className="ai" aria-label="Ask AI">
      <div className="aih">
        <div className="min-w-0 grow">
          <h2>Ask AI</h2>
        </div>
        <IconButton icon="x" label="Close" variant="ghost" small onClick={onClose} />
      </div>
      <div className="aib">
        <p className="text-[17px]/[25px] font-semibold">What do you want to know or change?</p>
        <p className="sec">This panel is not here yet.</p>
      </div>
    </aside>
  );
}
