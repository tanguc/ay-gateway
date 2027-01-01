import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { type Column, SortHead, Table } from "./table";

const rows = [{ name: "Key 10", used: 2 }, { name: "Key 2", used: 100 }, { name: "Key 1", used: 30 }];
const name: Column<(typeof rows)[number]> = { id: "name", head: "Key", cell: (r) => r.name, sort: (r) => r.name };
const used: Column<(typeof rows)[number]> = { id: "used", head: "Tokens", cell: (r) => r.used, sort: (r) => r.used };

test("inactive sortable headers still have a button and an arrow", () => {
  const html = renderToStaticMarkup(<SortHead column={name} rows={rows} by={{ id: "used", back: false }} onChange={() => {}} />);
  expect(html).toContain('<button type="button" class="srt">Key');
  expect(html).toContain('class="sort-ready"');
  expect(html).not.toContain("aria-sort");
});

test("sorts the full table before taking the first row", () => {
  const html = renderToStaticMarkup(<Table label="Keys" rows={rows} columns={[name, used]} rowKey={(r) => r.name} sorted="used" most={1} />);
  expect(html).toContain('aria-sort="descending"');
  expect(html).toContain(">Key 2</th>");
  expect(html).not.toContain(">Key 10</th>");
});
