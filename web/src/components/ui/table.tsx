import { type ReactNode, useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "../icon";

export type Column<T> = {
  id: string;
  head: ReactNode;
  cell: (row: T) => ReactNode;
  /** in percent of the table */
  width?: number;
  /** numbers go right, in mono */
  right?: boolean;
  /** makes the head a sort button. Text sorts from A, numbers from the highest */
  sort?: (row: T) => string | number;
  className?: string;
  /** left out below 640 px, for a table without `phone` */
  wide?: boolean;
};

type Props<T> = {
  /** what the table lists, for screen readers */
  label: string;
  rows: T[];
  rowKey: (row: T) => string;
  columns: Column<T>[];
  /** the row as an entry of a list, below 640 px. Without it the table stays */
  phone?: (row: T) => ReactNode;
  /** first sorted column */
  sorted?: string;
  /** rows of 57 px, for two lines of text */
  tall?: boolean;
  /** draws only so many, the first in the order that is picked */
  most?: number;
  className?: string;
  /** what all rows add up to, as the gateway says it. The cells of the columns get it */
  foot?: { name: ReactNode; row: T };
};

/** The first column names the row */
export function Table<T>({ label, rows, rowKey, columns, phone, sorted, tall, most, className, foot }: Props<T>) {
  const [by, setBy] = useState({ id: sorted ?? "", back: false });
  const all = useMemo(() => sortRows(rows, columns.find((c) => c.id === by.id)?.sort, by.back), [rows, columns, by]);
  const ordered = most ? all.slice(0, most) : all;
  return (
    <>
      <table className={cn("t", tall && "t2", phone && "hm", className)} aria-label={label}>
        <thead>
          <tr>
            {columns.map((c) => (
              <SortHead key={c.id} rows={rows} column={c} by={by} onChange={setBy} />
            ))}
          </tr>
        </thead>
        <tbody>
          {ordered.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map((c, i) => {
                const all = { key: c.id, className: cn(c.right && "r num", c.wide && "hm", c.className), children: c.cell(row) };
                const { key, ...rest } = all;
                return i === 0 ? <th key={key} scope="row" {...rest} /> : <td key={key} {...rest} />;
              })}
            </tr>
          ))}
        </tbody>
        {foot && (
          <tfoot>
            <tr>
              {columns.map((c, i) =>
                i === 0 ? (
                  <th key={c.id} scope="row" className="b">
                    {foot.name}
                  </th>
                ) : (
                  <td key={c.id} className={cn("b", c.right && "r num", c.wide && "hm", c.className)}>
                    {c.cell(foot.row)}
                  </td>
                ),
              )}
            </tr>
          </tfoot>
        )}
      </table>
      {phone && (
        <>
          <PhoneSort rows={rows} columns={columns} by={by} onChange={setBy} />
          <ul className="mo" aria-label={label}>
            {ordered.map((row) => (
              <li key={rowKey(row)}>{phone(row)}</li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

type Order = { id: string; back: boolean };
export type SortColumn<T> = Pick<Column<T>, "id" | "head" | "width" | "right" | "wide" | "sort">;
type SortProps<T> = { rows: T[]; by: Order; onChange: (by: Order) => void };

export function SortHead<T>({ rows, column: c, by, onChange }: SortProps<T> & { column: SortColumn<T> }) {
  const active = !!c.sort && by.id === c.id;
  const up = active && sortsUp(rows, c, by.back);
  return (
    <th scope="col" className={cn(c.right && "r", c.wide && "hm", c.sort && "sort-col")} style={c.width ? { width: `${c.width}%` } : undefined}
      aria-sort={active ? (up ? "ascending" : "descending") : undefined}>
      {c.sort ? (
        <button type="button" className="srt" onClick={() => onChange({ id: c.id, back: active && !by.back })}>
          {c.head}
          {active ? <Icon name="down" size={12} className={up ? "rotate-180" : undefined} /> : (
            <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" className="sort-ready" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
              <path d="m3.5 4.5 2.5-2 2.5 2m-5 3 2.5 2 2.5-2" />
            </svg>
          )}
        </button>
      ) : c.head}
    </th>
  );
}

export function PhoneSort<T>({ rows, columns, by, onChange }: SortProps<T> & { columns: SortColumn<T>[] }) {
  const choices = columns.filter((c) => c.sort && typeof c.head === "string");
  if (!choices.length) return null;
  return (
    <div className="mo px-card py-2">
      <label className="flex items-center gap-2 text-sm">
        <span className="sec shrink-0">Sort by</span>
        <select className="inp min-w-0" value={choices.some((c) => c.id === by.id) ? `${by.id}:${Number(by.back)}` : ""}
          onChange={(e) => {
            const [id = "", back] = e.currentTarget.value.split(":");
            onChange({ id, back: back === "1" });
          }}>
          <option value="">Default order</option>
          {choices.map((c) => (
            <optgroup key={c.id} label={String(c.head)}>
              {[false, true].map((back) => <option key={Number(back)} value={`${c.id}:${Number(back)}`}>{c.head} ({sortsUp(rows, c, back) ? "ascending" : "descending"})</option>)}
            </optgroup>
          ))}
        </select>
      </label>
    </div>
  );
}

export function sortRows<T>(rows: T[], sort: Column<T>["sort"], back: boolean): T[] {
  if (!sort) return rows;
  const sign = back ? -1 : 1;
  return [...rows].sort((a, b) => {
    const [x, y] = [sort(a), sort(b)];
    return sign * (typeof x === "number" && typeof y === "number" ? y - x : String(x).localeCompare(String(y), "en", { numeric: true }));
  });
}

function sortsUp<T>(rows: T[], c: SortColumn<T>, back: boolean) {
  const numbers = !!rows[0] && typeof c.sort?.(rows[0]) === "number";
  return numbers === back;
}
