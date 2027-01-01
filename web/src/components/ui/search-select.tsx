import { Combobox } from "@base-ui/react/combobox";
import { finds } from "@/lib/find";
import { Icon } from "../icon";
import type { Option } from "./field";

export type SearchOption = Option & { detail?: string; badge?: string; search?: string };

export function SearchSelect({ label, value, options, onChange }: { label: string; value: string; options: SearchOption[]; onChange: (value: string) => void }) {
  const selected = options.find((one) => one.value === value) ?? null;
  const title = selected ? [selected.label, selected.detail].filter(Boolean).join(", ") : label;
  return (
    <Combobox.Root<SearchOption> items={options} value={selected} onValueChange={(one) => onChange(one?.value ?? "")}
      isItemEqualToValue={(a, b) => a.value === b.value} itemToStringLabel={(one) => one.label}
      filter={(one, query) => finds(query, one.label, one.detail, one.search)} autoHighlight>
      <Combobox.Trigger aria-label={`${label}: ${title}`} title={title} className="inp flex items-center gap-2 text-left">
        <span className="min-w-0 flex-1 truncate">{selected?.label ?? label}</span>
        {selected?.badge && <span className="sec max-w-[42%] truncate text-xs">{selected.badge}</span>}
        <Icon name="down" size={12} className="shrink-0" />
      </Combobox.Trigger>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={6} align="start" collisionPadding={12} className="z-50">
          <Combobox.Popup className="flex max-h-[min(360px,var(--available-height))] w-[min(328px,var(--available-width))] flex-col overflow-hidden rounded-lg border border-border bg-card text-foreground shadow-lg">
            <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 focus-within:bg-background">
              <Icon name="find" size={15} className="sec shrink-0" />
              <Combobox.Input aria-label={`Find ${label.toLowerCase()}`} placeholder="Name, email or provider" className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none focus-visible:outline-none" />
            </div>
            <Combobox.Empty className="sec px-3 py-3 text-sm">No matching accounts</Combobox.Empty>
            <Combobox.List className="overflow-y-auto overscroll-contain p-1">
              {(one: SearchOption) => (
                <Combobox.Item key={one.value} value={one} className="flex min-h-9 cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm data-highlighted:bg-[var(--hover)] data-selected:bg-background">
                  <span className="min-w-0 grow [overflow-wrap:anywhere]">
                    <span className="block font-medium leading-tight">{one.label}</span>
                    {one.detail && <span className="sec mt-0.5 block text-xs leading-tight">{one.detail}</span>}
                  </span>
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
