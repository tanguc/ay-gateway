import { accountList, keys, unnamed } from "../data";
import { ago, asks, asksIfSet, refuse, type Routes } from "../lib";

export const routes: Routes = {
  "GET /config-file": ({ flags }) =>
    flags.has("bad")
      ? { valid: false, problem: { line: 42, reason: "a quote is never closed" }, changes: null, etag: '"broken"' }
      : { valid: true, problem: null, changes: [], etag: '"fine"' },
  "POST /config-file/put-back": asks(({ flags }) => {
    if (!flags.has("bad")) return refuse(409, "config_valid", "The config file is valid.");
    flags.delete("bad");
    return { status: "ok", kept_as: "config.broken-1.yaml" };
  }),
  "GET /gateway": ({ flags }) => ({
    started_at: ago((6 * 24 + 4) * 60),
    address: "https://gateway.acme.test",
    address_from: "config",
    version: "1.9.2",
    added_ms_p95: 38,
    added_requests: 1000,
    ...(!flags.has("viewer") && {
      rules: flags.has("open")
        ? { state: "off", required: false, since: ago(30), since_exact: true, unchecked_requests: 212, can_start: !flags.has("noplugin"), ...(flags.has("noplugin") && { cannot_start: "plugin_missing" }) }
        : flags.has("off")
          ? { state: "closed", required: true, since: ago(30), since_exact: true, can_start: true }
          : { state: "running", required: false },
      paused: flags.has("paused") ? { at: ago(22), by: "Alex" } : null,
      keys: keys.length + unnamed.length,
    }),
    ...(!flags.has("viewer") && { accounts: accountList().length }),
  }),
  // mustrestart: the rules need the listener to start again
  "POST /rules/start": asksIfSet(({ flags }) => {
    if (!flags.has("open") && !flags.has("off")) return refuse(409, "rules_running", "The access rules run already.");
    if (flags.has("mustrestart")) return refuse(409, "restart_needed", "The gateway has to restart first.");
    flags.delete("open");
    flags.delete("off");
    return { status: "ok", rules: { state: "running", required: false } };
  }),
  "POST /keys/pause-all": asks(({ flags }) => {
    if (flags.has("paused")) return refuse(409, "already_paused", "All keys are paused already.");
    flags.add("paused");
    return { status: "ok", paused: { at: ago(0), by: "Alex" } };
  }),
  "POST /keys/resume-all": asksIfSet(({ flags }) => {
    if (!flags.delete("paused")) return refuse(409, "not_paused", "The keys are not paused.");
    return { status: "ok" };
  }),
};
