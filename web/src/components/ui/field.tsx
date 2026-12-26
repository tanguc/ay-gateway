import { type ComponentProps, type ReactNode, useId, useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "../icon";

type FieldProps = {
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  className?: string;
  /** gets what ties the input to its hint and error */
  children: (props: { id: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode;
};

/** Label, input, and below it the hint or what is wrong */
export function Field({ label, hint, error, className, children }: FieldProps) {
  const id = useId();
  const below = error || hint;
  return (
    <div className={cn("fld", className)}>
      <label className="lb" htmlFor={id}>
        {label}
      </label>
      {children({ id, ...(error && { "aria-invalid": true }), ...(below && { "aria-describedby": `${id}-b` }) })}
      {below && (
        <p className={cn("sm", error ? "bad" : "sec")} id={`${id}-b`} role={error ? "alert" : undefined}>
          {below}
        </p>
      )}
    </div>
  );
}

export function Input({ className, ...rest }: ComponentProps<"input">) {
  return <input className={cn("inp", className)} autoComplete="off" {...rest} />;
}

type NumberProps = Omit<ComponentProps<"input">, "onChange" | "value" | "min" | "max"> & {
  value: string;
  onChange: (value: string) => void;
  min: number;
  max: number;
  /** instead of onChange for a step: the form for shares moves the other shares too */
  onStep?: (to: number) => void;
  /** outer width, like w-20 */
  className?: string;
};

/**
 * A whole number. Up and Down change it by 1, with Shift by 10. The text stays
 * as it is typed, so the form says what is wrong with it. No type="number": that
 * changes with the wheel and hides what can't be read
 */
export function NumberInput({ value, onChange, min, max, onStep, className, readOnly, disabled, onKeyDown, ...rest }: NumberProps) {
  const input = useRef<HTMLInputElement>(null);
  const stepped = useRef(false);
  const now = value.trim() === "" ? Number.NaN : Number(value);
  const fixed = readOnly || disabled;
  const step = (by: number) => {
    const from = Number.isNaN(now) && value.trim() === "" ? 0 : now;
    if (fixed || !Number.isFinite(from)) return;
    const to = Math.min(max, Math.max(min, Math.round(from) + by));
    if (to === now) return;
    stepped.current = true;
    if (onStep) onStep(to);
    else onChange(String(to));
  };
  // the number stays selected, so the next digit replaces it
  useLayoutEffect(() => {
    if (stepped.current && document.activeElement === input.current) input.current?.select();
    stepped.current = false;
  }, [value]);
  const button = (by: 1 | -1) => (
    <button
      type="button"
      tabIndex={-1}
      aria-label={by > 0 ? "One more" : "One less"}
      disabled={by > 0 ? now >= max : now <= min}
      // the field keeps the focus, and a phone does not open its keyboard
      onPointerDown={(e) => e.preventDefault()}
      onClick={(e) => step(e.shiftKey ? by * 10 : by)}
    >
      <Icon name="down" size={12} className={by > 0 ? "rotate-180" : undefined} />
    </button>
  );
  return (
    <span className={cn("nin", className)}>
      <Input
        {...rest}
        ref={input}
        className="num"
        role="spinbutton"
        inputMode="numeric"
        aria-valuenow={Number.isFinite(now) ? now : undefined}
        aria-valuemin={min}
        aria-valuemax={max}
        readOnly={readOnly}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          onKeyDown?.(e);
          if ((e.key !== "ArrowUp" && e.key !== "ArrowDown") || e.altKey || e.ctrlKey || e.metaKey) return;
          // the caret and the page stay where they are, also at the end of the range
          e.preventDefault();
          step((e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1));
        }}
      />
      {!fixed && (
        <span className="ud">
          {button(1)}
          {button(-1)}
        </span>
      )}
    </span>
  );
}

type TextFieldProps = Omit<ComponentProps<"input">, "onChange" | "value"> & {
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  value: string;
  onChange: (value: string) => void;
  inputClass?: string;
};

export function TextField({ label, hint, error, className, inputClass, onChange, ...rest }: TextFieldProps) {
  return (
    <Field label={label} hint={hint} error={error} className={className}>
      {(tie) => <Input {...tie} {...rest} className={inputClass} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
}

export type Option<T extends string = string> = { value: T; label: string };

type SelectProps<T extends string> = {
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
  /** for a select without a visible label */
  label?: string;
  className?: string;
  id?: string;
};

export function Select<T extends string>({ value, options, onChange, label, className, ...rest }: SelectProps<T>) {
  return (
    <select className={cn("inp", className)} aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)} {...rest}>
      {options.map((one) => (
        <option key={one.value} value={one.value}>
          {one.label}
        </option>
      ))}
    </select>
  );
}

/** The filter above a list */
export function SearchInput(props: { label: string; placeholder?: string; value: string; onChange: (value: string) => void; className?: string }) {
  return (
    <div className={cn("relative max-w-[320px] flex-[1_1_220px]", props.className)}>
      <span className="dim pointer-events-none absolute inset-y-0 left-[11px] flex items-center">
        <Icon name="find" size={14} />
      </span>
      <Input
        type="search"
        className="pl-8"
        aria-label={props.label}
        placeholder={props.placeholder}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
      />
    </div>
  );
}
