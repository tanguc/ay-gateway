import type { ReactNode } from "react";

const shapes = {
  home: (
    <>
      <path d="M2.5 7.2L8 2.8l5.5 4.4V13a.8.8 0 0 1-.8.8H3.3a.8.8 0 0 1-.8-.8z" />
      <path d="M6.4 13.6V9.6h3.2v4" />
    </>
  ),
  use: (
    <>
      <path d="M3 13V9M8 13V3M13 13V6.5" />
    </>
  ),
  key: (
    <>
      <circle cx="5.2" cy="10.8" r="2.7" />
      <path d="M7.2 8.8L13 3M10.6 5.4l1.9 1.9" />
    </>
  ),
  access: (
    <>
      <circle cx="6" cy="5.4" r="2.4" />
      <path d="M1.8 13.2c.3-2.5 2-3.9 4.2-3.9s3.9 1.4 4.2 3.9" />
      <path d="M11 7.4l1.4 1.4 2.3-2.6" />
    </>
  ),
  acct: (
    <>
      <rect x="2" y="3.2" width="12" height="9.6" rx="1.6" />
      <path d="M2 6.6h12M4.6 10h2.6" />
    </>
  ),
  model: (
    <>
      <path d="M8 1.9l5.3 3v6.2L8 14.1l-5.3-3V4.9z" />
      <path d="M2.9 5L8 8l5.1-3M8 8v6" />
    </>
  ),
  route: (
    <>
      <circle cx="3.6" cy="8" r="1.5" />
      <circle cx="12.6" cy="3.8" r="1.5" />
      <circle cx="12.6" cy="12.2" r="1.5" />
      <path d="M5.1 8c3.4 0 2.8-4.2 6-4.2M5.1 8c3.4 0 2.8 4.2 6 4.2" />
    </>
  ),
  log: (
    <>
      <path d="M3 4h10M3 8h10M3 12h6" />
    </>
  ),
  hist: (
    <>
      <path d="M2.6 8a5.4 5.4 0 1 0 1.7-3.9L2.6 5.6M2.6 2.6v3h3" />
      <path d="M8 5v3.2l2.1 1.3" />
    </>
  ),
  set: (
    <>
      <circle cx="8" cy="8" r="2.1" />
      <path d="M8 1.6v1.8M8 12.6v1.8M1.6 8h1.8M12.6 8h1.8M3.5 3.5l1.3 1.3M11.2 11.2l1.3 1.3M3.5 12.5l1.3-1.3M11.2 4.8l1.3-1.3" />
    </>
  ),
  pool: (
    <>
      <rect x="2" y="2.6" width="5" height="4" rx="1" />
      <rect x="2" y="9.4" width="5" height="4" rx="1" />
      <path d="M7 4.6h2.200c1 0 1.300.6 1.300 1.400v4c0 .8-.3 1.400-1.300 1.400H7M10.500 8H14" />
    </>
  ),
  spark: (
    <>
      <path d="M8 2l1.500 4.500L14 8l-4.500 1.500L8 14l-1.500-4.500L2 8l4.500-1.500z" />
    </>
  ),
  send: (
    <>
      <path d="M8 13V3.200M3.800 7.200L8 3l4.200 4.200" />
    </>
  ),
  find: (
    <>
      <circle cx="7" cy="7" r="4.3" />
      <path d="M10.3 10.3L14 14" />
    </>
  ),
  menu: (
    <>
      <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />
    </>
  ),
  x: (
    <>
      <path d="M3.8 3.8l8.4 8.4M12.2 3.8l-8.4 8.4" />
    </>
  ),
  more: (
    <>
      <circle cx="3.4" cy="8" r=".7" />
      <circle cx="8" cy="8" r=".7" />
      <circle cx="12.6" cy="8" r=".7" />
    </>
  ),
  plus: (
    <>
      <path d="M8 3v10M3 8h10" />
    </>
  ),
  right: (
    <>
      <path d="M6 3.5L10.5 8 6 12.5" />
    </>
  ),
  left: (
    <>
      <path d="M10 3.5L5.5 8l4.5 4.5" />
    </>
  ),
  down: (
    <>
      <path d="M4 6.2l4 4 4-4" />
    </>
  ),
  check: (
    <>
      <path d="M3.4 8.4l3 3 6.2-6.6" />
    </>
  ),
  dash: (
    <>
      <path d="M4 8h8" />
    </>
  ),
  copy: (
    <>
      <rect x="5.4" y="5.4" width="8" height="8" rx="1.4" />
      <path d="M10.6 5.4V3.6a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h1.8" />
    </>
  ),
  renew: (
    <>
      <path d="M13.4 8a5.4 5.4 0 1 1-1.6-3.8" />
      <path d="M13.4 2.4v3h-3" />
    </>
  ),
  pause: (
    <>
      <path d="M5.6 3.4v9.2M10.4 3.4v9.2" />
    </>
  ),
  person: (
    <>
      <circle cx="8" cy="5.2" r="2.6" />
      <path d="M3 13.6c.4-2.9 2.3-4.4 5-4.4s4.6 1.5 5 4.4" />
    </>
  ),
  clock: (
    <>
      <circle cx="8" cy="8" r="5.8" />
      <path d="M8 4.8V8l2.2 1.6" />
    </>
  ),
  open: (
    <>
      <circle cx="8" cy="8" r="5.8" />
      <path d="M8 4.8v3.8M8 11v.1" />
    </>
  ),
  tri: (
    <>
      <path d="M8 2.2l6.3 11.2H1.7z" />
      <path d="M8 6.4v3.2M8 11.4v.1" />
    </>
  ),
  shield: (
    <>
      <path d="M8 1.8l5 1.9v4c0 3.2-2 5.4-5 6.5-3-1.1-5-3.3-5-6.5v-4z" />
    </>
  ),
  mail: (
    <>
      <rect x="2" y="3.4" width="12" height="9.2" rx="1.4" />
      <path d="M2.4 4.4L8 8.8l5.6-4.4" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof shapes;

type Props = { name: IconName; size?: number; width?: number; className?: string; label?: string };

// Icon is decoration unless it has a label.
export function Icon({ name, size = 16, width = 1.5, className, label }: Props) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {shapes[name]}
    </svg>
  );
}
