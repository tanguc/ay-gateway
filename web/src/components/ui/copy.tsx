import { useState } from "react";
import { toast } from "@/lib/toast";
import { Button } from "./button";
import { Note } from "./note";

export async function copyText(text: string, done = "Copied") {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
    return true;
  } catch {
    // http on another machine has no clipboard
    toast({ text: "The browser does not let this page copy. Select the text and copy it yourself.", tone: "warn" });
    return false;
  }
}

type CopyProps = { text: string; children?: string; small?: boolean; variant?: "default" | "primary"; done?: string; onCopied?: () => void };

export function CopyButton({ text, children = "Copy", small = true, variant, done, onCopied }: CopyProps) {
  return (
    <Button small={small} variant={variant} icon="copy" onClick={async () => (await copyText(text, done)) && onCopied?.()}>
      {children}
    </Button>
  );
}

/**
 * A key, a link or an admin key that is shown this one time. Keep `secret` in
 * the state of the dialog that shows it, never in a query, a store or a url.
 */
export function SecretBox({ secret, button = "Copy key", onCopied }: { secret: string; button?: string; onCopied?: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Note className="items-center border-primary">
      <span className="num grow text-[14px] [overflow-wrap:anywhere] select-all">{secret}</span>
      <CopyButton
        text={secret}
        variant={copied ? "default" : "primary"}
        onCopied={() => {
          setCopied(true);
          onCopied?.();
        }}
      >
        {copied ? "Copied" : button}
      </CopyButton>
    </Note>
  );
}
