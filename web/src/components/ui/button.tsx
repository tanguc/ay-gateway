import type { ComponentProps, MouseEvent, ReactNode } from "react";
import { Link } from "wouter";
import { cn } from "@/lib/cn";
import { Icon, type IconName } from "../icon";

const looks = {
  default: "",
  /** one per screen */
  primary: "pri",
  ghost: "gho",
  /** opens a removal */
  danger: "des",
  /** the last step of a removal, nowhere else */
  remove: "desf",
};

type Look = {
  variant?: keyof typeof looks;
  small?: boolean;
  icon?: IconName;
  children?: ReactNode;
  className?: string;
  /** stays in reach of the keyboard, but does nothing */
  disabled?: boolean;
};

type ButtonProps = Look & { busy?: boolean } & Omit<ComponentProps<"button">, "disabled" | "children">;

export function Button({ variant = "default", small, icon, children, className, disabled, busy, onClick, type = "button", ...rest }: ButtonProps) {
  const off = disabled || busy;
  return (
    <button
      type={type}
      className={cn("btn", looks[variant], small && "s", !children && "ic", className)}
      aria-disabled={off || undefined}
      aria-busy={busy || undefined}
      onClick={(e: MouseEvent<HTMLButtonElement>) => {
        if (off) e.preventDefault();
        else onClick?.(e);
      }}
      {...rest}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

/** Only an icon, so it needs a label */
export function IconButton({ label, ...rest }: Omit<ButtonProps, "children" | "icon"> & { icon: IconName; label: string }) {
  return <Button aria-label={label} title={label} {...rest} />;
}

/** Looks like a button and goes to another page */
export function ButtonLink({ to, variant = "default", small, icon, children, className }: Look & { to: string }) {
  return (
    <Link href={to} className={cn("btn", looks[variant], small && "s", className)}>
      {icon && <Icon name={icon} />}
      {children}
    </Link>
  );
}

/** Text that does something */
export function TextButton({ className, type = "button", ...rest }: ComponentProps<"button">) {
  return <button type={type} className={cn("lnk", className)} {...rest} />;
}

export function TextLink({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  return (
    <Link href={to} className={cn("lnk", className)}>
      {children}
    </Link>
  );
}
