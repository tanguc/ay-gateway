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
              <th
                key={c.id}
                scope="col"
                className={cn(c.right && "r", c.wide && "hm")}
                style={c.width ? { width: `${c.width}%` } : undefined}
                aria-sort={by.id === c.id ? (sortsUp(rows, c, by.back) ? "ascending" : "descending") : undefined}
              >
                {c.sort ? (
                  <button type="button" className="srt" onClick={() => setBy({ id: c.id, back: by.id === c.id && !by.back })}>
                    {c.head}
                    {by.id === c.id && <Icon name="down" size={12} className={sortsUp(rows, c, by.back) ? "rotate-180" : undefined} />}
                  </button>
                ) : (
                  c.head
                )}
              </th>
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
        <ul className="mo" aria-label={label}>
          {ordered.map((row) => (
            <li key={rowKey(row)}>{phone(row)}</li>
          ))}
        </ul>
      )}
    </>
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

function sortsUp<T>(rows: T[], c: Column<T>, back: boolean) {
  const numbers = !!rows[0] && typeof c.sort?.(rows[0]) === "number";
  return numbers === back;
}
