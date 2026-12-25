import { Component, type ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { State } from "@/components/ui/states";

/** A page that breaks takes only itself down */
export class Boundary extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  override render() {
    if (!this.state.broken) return this.props.children;
    return (
      <Card label="This page broke">
        <State icon="tri" tone="bad" title="This page broke" action={<Button onClick={() => location.reload()}>Load it again</Button>}>
          The gateway goes on. After an update of the gateway, loading the page again is enough.
        </State>
      </Card>
    );
  }
}
