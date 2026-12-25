import { type KeyboardEvent, type ReactNode, useRef } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "../icon";

type CheckProps = { checked: boolean | "mixed"; onChange: (on: boolean) => void; label?: string; disabled?: boolean; children?: ReactNode };

/** With children the text belongs to it, without them it needs a label */
export function Checkbox({ checked, onChange, label, disabled, children }: CheckProps) {
  const flip = () => !disabled && onChange(checked !== true);
  const box = (
    <button type="button" role="checkbox" className="cb" aria-checked={checked} aria-label={label} aria-disabled={disabled} onClick={flip}>
      {checked && <Icon name={checked === "mixed" ? "dash" : "check"} size={12} width={2.4} />}
    </button>
  );
  if (!children) return box;
  // a label around the button gives the text to it, and a click on the text to the button
  return (
    <label className="st cursor-pointer whitespace-normal">
      {box}
      {children}
    </label>
  );
}

export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      className={cn("sw1", disabled && "opacity-40")}
      aria-checked={on}
      aria-label={label}
      aria-disabled={disabled}
      onClick={() => !disabled && onChange(!on)}
    />
  );
}

// arrow keys move and pick, as in every radio group and tab list
function step(e: KeyboardEvent, i: number, n: number, go: (i: number) => void) {
  const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!by) return;
  e.preventDefault();
  go((i + by + n) % n);
}

type Item<T extends string> = { value: T; label: ReactNode; count?: number };
type PickProps<T extends string> = { label: string; value: T; items: Item<T>[]; onChange: (value: T) => void; className?: string };

/** The segmented control: white when on, never orange */
export function Segmented<T extends string>({ label, value, items, onChange, className }: PickProps<T>) {
  return (
    <div className={cn("seg", className)} role="group" aria-label={label}>
      {items.map((one) => (
        <button key={one.value} type="button" aria-pressed={one.value === value} onClick={() => onChange(one.value)}>
          {one.label}
          {one.count !== undefined && <span className="num ml-1 text-[12px]">{one.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>({ label, value, items, onChange, className }: PickProps<T>) {
  const all = useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <div className={cn("tabs", className)} role="tablist" aria-label={label}>
      {items.map((one, i) => (
        <button
          key={one.value}
          ref={(el) => {
            all.current[i] = el;
          }}
          type="button"
          role="tab"
          aria-selected={one.value === value}
          tabIndex={one.value === value ? 0 : -1}
          onClick={() => onChange(one.value)}
          onKeyDown={(e) =>
            step(e, i, items.length, (to) => {
              onChange(items[to]!.value);
              all.current[to]?.focus();
            })
          }
        >
          {one.label}
        </button>
      ))}
    </div>
  );
}

type RadioItem<T extends string> = { value: T; label: ReactNode; note?: ReactNode; disabled?: boolean };

/** Cards with a round mark, for a choice that needs a sentence each */
export function RadioCards<T extends string>(props: Omit<PickProps<T>, "items"> & { items: RadioItem<T>[] }) {
  const { label, value, items, onChange, className } = props;
  const all = useRef<(HTMLButtonElement | null)[]>([]);
  const open = items.filter((one) => !one.disabled);
  const first = open.some((one) => one.value === value) ? value : open[0]?.value;
  return (
    <div className={cn("flex flex-col gap-2", className)} role="radiogroup" aria-label={label}>
      {items.map((one, i) => (
        <button
          key={one.value}
          ref={(el) => {
            all.current[i] = el;
          }}
          type="button"
          role="radio"
          className="rd"
          aria-checked={one.value === value}
          aria-disabled={one.disabled}
          tabIndex={one.value === first ? 0 : -1}
          onClick={() => !one.disabled && onChange(one.value)}
          onKeyDown={(e) =>
            step(e, open.indexOf(one), open.length, (to) => {
              onChange(open[to]!.value);
              all.current[items.indexOf(open[to]!)]?.focus();
            })
          }
        >
          <span className="rb" aria-hidden="true" />
          <span className="min-w-0 grow">
            <span className="b">{one.label}</span>
            {one.note && <span className="sm sec block">{one.note}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}
