import { Combobox } from "@base-ui/react/combobox";
import { finds } from "@/lib/find";
import { Icon } from "../icon";
import type { Option } from "./field";

type SearchOption = Option & { search?: string };

export function SearchSelect({ label, value, options, onChange }: { label: string; value: string; options: SearchOption[]; onChange: (value: string) => void }) {
  const selected = options.find((one) => one.value === value) ?? null;
  return (
    <Combobox.Root<SearchOption> items={options} value={selected} onValueChange={(one) => onChange(one?.value ?? "")}
      isItemEqualToValue={(a, b) => a.value === b.value} filter={(one, query) => finds(query, one.label, one.search)} autoHighlight>
      <Combobox.Trigger aria-label={`${label}: ${selected?.label ?? ""}`} className="inp flex items-center justify-between gap-2 text-left">
        <span className="truncate">{selected?.label ?? label}</span><Icon name="down" size={12} />
      </Combobox.Trigger>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={4} align="start" className="z-50">
          <Combobox.Popup className="flex max-h-[var(--available-height)] w-[min(360px,calc(100vw-24px))] flex-col overflow-hidden rounded-lg border border-border bg-card p-1.5 text-foreground shadow-lg">
            <Combobox.Input aria-label={`Find ${label.toLowerCase()}`} placeholder="Find by name or provider" className="inp shrink-0" />
            <Combobox.Empty className="sec px-2 py-2">No account matches.</Combobox.Empty>
            <Combobox.List className="overflow-y-auto">
              {(one: Option) => (
                <Combobox.Item key={one.value} value={one} className="flex cursor-default items-center gap-2 rounded px-2 py-1.5 text-sm data-highlighted:bg-background">
                  <span className="min-w-0 grow [overflow-wrap:anywhere]">{one.label}</span>
                  <Combobox.ItemIndicator><Icon name="check" size={14} /></Combobox.ItemIndicator>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
