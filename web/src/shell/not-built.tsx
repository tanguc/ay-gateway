import { Card } from "@/components/ui/card";
import { State } from "@/components/ui/states";
import { base } from "@/lib/base";
import { Page } from "./page";

/** Stands in for a page until it is there */
export function NotBuilt({ title, sub }: { title: string; sub: string }) {
  return (
    <Page title={title} sub={sub}>
      <Card label={title}>
        <State
          icon="open"
          title="This page is not here yet"
          action={
            <a className="btn" href={`${base}/old`}>
              Open the earlier back office
            </a>
          }
        >
          The earlier back office does this until then. It asks you to sign in again.
        </State>
      </Card>
    </Page>
  );
}
