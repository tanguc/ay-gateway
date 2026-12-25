import { accountList } from "../data";
import { ago, asks, refuse, type Routes } from "../lib";

export const routes: Routes = {
  "GET /accounts": ({ flags }) => {
    if (flags.has("empty")) return { accounts: [] };
    const all = accountList();
    return { accounts: flags.has("fine") ? all.filter((a) => !["copilot-work", "claude-client"].includes(a.name)) : all };
  },
  "GET /config-file": ({ flags }) =>
    flags.has("bad")
      ? { valid: false, problem: { line: 42, reason: "a quote is never closed" }, changes: null, etag: '"broken"' }
      : { valid: true, problem: null, changes: [], etag: '"fine"' },
  "POST /config-file/put-back": asks(({ flags }) => {
    if (!flags.has("bad")) return refuse(409, "config_valid", "The config file is valid.");
    flags.delete("bad");
    return { status: "ok", kept_as: "config.broken-1.yaml" };
  }),
  "GET /gateway": ({ flags }) => ({ ...(flags.has("paused") && { paused: { at: ago(22), by: "Alex" } }), started_at: ago((6 * 24 + 4) * 60), address: "https://gateway.acme.test", added_ms_p95: 38, latest_version: "1.10.0" }),
};
