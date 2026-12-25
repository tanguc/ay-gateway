import { type ComponentProps, type ReactNode, useId } from "react";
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
