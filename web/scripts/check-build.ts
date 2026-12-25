import { $ } from "bun";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// The built page is committed, so go build works without bun. This builds it
// again somewhere else and compares the two.
const committed = path.resolve(import.meta.dir, "../../internal/adminpage/web2");
const fresh = mkdtempSync(path.join(tmpdir(), "ay-web-"));
let same = true;
try {
  await $`bun run vite build --logLevel error --outDir ${fresh} --emptyOutDir`.cwd(path.dirname(import.meta.dir));
  const list = (dir: string) => [...new Bun.Glob("**/*").scanSync({ cwd: dir, dot: true })].sort();
  for (const name of new Set([...list(committed), ...list(fresh)])) {
    const [a, b] = [Bun.file(path.join(committed, name)), Bun.file(path.join(fresh, name))];
    if ((await a.exists()) && (await b.exists()) && Bun.hash(await a.bytes()) === Bun.hash(await b.bytes())) continue;
    same = false;
    console.log(`differs: ${name}`);
  }
} finally {
  rmSync(fresh, { recursive: true, force: true });
}
console.log(same ? "the built page fits its source" : "run `bun run build` in web/ and commit internal/adminpage/web2");
process.exit(same ? 0 : 1);
