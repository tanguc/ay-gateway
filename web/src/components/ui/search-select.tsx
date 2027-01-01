import { Combobox } from "@base-ui/react/combobox";
import { useRef } from "react";
import { cn } from "@/lib/cn";
import { finds } from "@/lib/find";
import { Icon } from "../icon";
import type { Option } from "./field";

/** head is the line over a group, and picks all of it. inset is a line of that group. note stands at the end of the line */
export type SearchOption = Option & { detail?: string; note?: string; search?: string; head?: boolean; inset?: boolean };

export function SearchSelect({ label, value, options, onChange }: { label: string; value: string; options: SearchOption[]; onChange: (value: string) => void }) {
  const selected = options.find((one) => one.value === value) ?? null;
  const title = selected ? [selected.label, selected.detail].filter(Boolean).join(", ") : label;
  const list = useRef<HTMLDivElement>(null);
  return (
    <Combobox.Root<SearchOption> items={options} value={selected} onValueChange={(one) => onChange(one?.value ?? "")}
      isItemEqualToValue={(a, b) => a.value === b.value} itemToStringLabel={(one) => one.label}
      filter={(one, query) => finds(query, one.label, one.detail, one.search)} autoHighlight
      // what fits best is at the top, also after the list was scrolled
      onInputValueChange={() => list.current?.scrollTo(0, 0)}>
      <Combobox.Trigger aria-label={`${label}: ${title}`} title={title} className="inp flex items-center gap-2 text-left">
        <span className="min-w-0 flex-1 truncate">{selected?.label ?? label}</span>
        {selected?.inset && <span className="sec max-w-[42%] truncate text-xs">{selected.detail?.split(" · ")[0]}</span>}
        <Icon name="down" size={12} className="shrink-0" />
      </Combobox.Trigger>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={6} align="start" collisionPadding={12} className="z-50">
          <Combobox.Popup className="flex max-h-[min(440px,var(--available-height))] w-[min(360px,var(--available-width))] flex-col overflow-hidden rounded-lg border border-border bg-card text-foreground shadow-lg">
            <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 focus-within:bg-background">
              <Icon name="find" size={15} className="sec shrink-0" />
              <Combobox.Input aria-label={`Find ${label.toLowerCase()}`} placeholder="Name, email or provider" className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none focus-visible:outline-none" />
            </div>
            <Combobox.Empty className="sec px-3 py-3 text-sm empty:hidden">No matching accounts</Combobox.Empty>
            <Combobox.List ref={list} className="overflow-y-auto overscroll-contain p-1">
              {(one: SearchOption) => (
                <Combobox.Item key={one.value} value={one} className={cn("flex min-h-9 cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm data-highlighted:bg-[var(--hover)] data-selected:bg-background", one.inset && "pl-5", one.head && "mt-1")}>
                  <span className="min-w-0 grow [overflow-wrap:anywhere]">
                    <span className={cn("block leading-tight", one.head ? "font-semibold" : "font-medium")}>{one.label}</span>
                    {one.detail && <span className="sec mt-0.5 block text-xs leading-tight">{one.detail}</span>}
                  </span>
                  {one.note && <span className="num sec shrink-0 text-xs">{one.note}</span>}
                  <Combobox.ItemIndicator className="shrink-0"><Icon name="check" size={14} /></Combobox.ItemIndicator>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
