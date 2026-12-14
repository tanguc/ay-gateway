# Upgrading from tosun-gateway 0.1

0.2.0 renames tosun-gateway to ay-gateway. Requests, routing and the config format don't change.

## Names

- Go module: `github.com/tanguc/ay-gateway` (was `github.com/tanguc/tosun-gateway`); the SDK package
  `sdk/tosun` is now `sdk/ay`.
- Binary and `-version` banner: `ay-gateway`. Release archives are `ay-gateway_<version>_<os>_<arch>`.
- Docker image `tanguc/ay-gateway`. Inside the container the paths are `/ay-gateway/...` and
  `/root/.ay-gateway`; the compose variables are `AY_IMAGE`, `AY_CONFIG_PATH`, `AY_AUTH_PATH`,
  `AY_LOG_PATH`, `AY_PLUGIN_PATH` and `AY_HOME_PATH`.
- Default auth dir: `~/.ay-gateway` (was `~/.tosun-gateway`). If you relied on the default, move the
  directory or set `oauth.auth-dir`.

## Environment

The gateway reads `AY_ANTIGRAVITY_CLIENT_ID` and `AY_ANTIGRAVITY_CLIENT_SECRET`. When they are unset it
still reads `TOSUN_ANTIGRAVITY_CLIENT_ID` and `TOSUN_ANTIGRAVITY_CLIENT_SECRET`. That fallback goes away
in the next release, so rename them now: without them Antigravity sign-in runs with an empty OAuth
client and fails.

## Plugins

The entry point is `ay_plugin_init`, the C types are `ay_buffer`, `ay_host_api`, `ay_plugin_api` and
`ay_*_fn`, and the export macro is `AY_EXPORT`. The structs and the ABI version are unchanged.

The host still loads a plugin that only exports `tosun_plugin_init`, until the next release. Rebuild
your plugins against `github.com/tanguc/ay-gateway` before then.

Shadow copies are now named `ay-plugin-<id>-<hash>`. Old `tosun-plugin-*` copies in the plugin
`.shadow` directory are no longer cleaned up and can be deleted.

## Values sent upstream or persisted

Everything that carried the old name now says `ay-gateway`: user agents and headers sent to providers,
the Codex sign-in hint, prompt-cache and session hash seeds, the Antigravity compaction key, the mDNS
product id, the git store refs (`refs/tags/ay-refresh/`, `refs/ay-refresh-pending/`) and
the Postgres advisory lock keys. After the upgrade expect:

- one round of prompt-cache misses (Codex, OpenAI-compatible) and new sticky-routing and session ids
- Antigravity compaction capsules made by 0.1 can't be read
- Kimi sees a new device id
- 0.1 and 0.2 instances don't see each other over mDNS
- refresh claims pending under the old git refs are not picked up; don't run 0.1 and 0.2 against the
  same git or Postgres store at the same time
