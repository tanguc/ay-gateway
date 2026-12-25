import path from "node:path";

// what a browser loads, gzipped. The first load has a limit
const dir = path.resolve(import.meta.dir, "../../internal/adminpage/web2");
const limit = 150;
const html = await Bun.file(path.join(dir, "index.html")).text();
let first = 0;
const rows: [string, number, string][] = [];
for (const name of [...new Bun.Glob("assets/*.{js,css}").scanSync(dir)].sort()) {
  const kb = Bun.gzipSync(await Bun.file(path.join(dir, name)).bytes()).length / 1024;
  const initial = html.includes(name);
  if (initial && name.endsWith(".js")) first += kb;
  rows.push([name.replace("assets/", ""), kb, initial ? "at once" : ""]);
}
for (const [name, kb, when] of rows) console.log(`${kb.toFixed(1).padStart(7)} kB  ${name}  ${when}`);
console.log(`first load: ${first.toFixed(1)} kB of script, gzipped (limit ${limit})`);
if (first > limit) process.exit(1);
