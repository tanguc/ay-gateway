# Plugins

Plugins are shared libraries loaded at startup. A plugin exports one C entry point,
`ay_plugin_init`, and talks to the host through the ABI in `sdk/pluginabi` (ABI version 1). Plugins
can add executors, auth providers, request and response translators, schedulers, management routes
and CLI commands.

Enable them in the config:

```yaml
plugins:
  enabled: true
  dir: "~/.local/share/ay-gateway/plugins"
  configs:
    my-plugin:
      enabled: true
  require: []   # plugin IDs that must be active, or the gateway refuses to start
```

What the gateway reads on macOS, in this order:

1. `<plugins.dir>/darwin/<arch>/*.dylib`, where `<arch>` is `arm64` or `amd64`
2. `<plugins.dir>/*.dylib`

Only regular files directly inside those two directories count; there is no recursion. A file
named `<id>.dylib` or `<id>-v<version>.dylib` defines plugin `<id>`. If one ID has several files,
the highest version wins (a versioned file beats an unversioned one, and a version pinned in
`plugins.configs.<id>.store.version` beats both). On a tie the architecture directory wins. After a
plugin loads, the host deletes the other files of the same ID it did not pick, so keep one copy of
each plugin. `plugins.dir` accepts `~` and absolute paths. A relative path is resolved against the
working directory of the process. If it is unset, the default is `plugins`.

A plugin only runs when `plugins.enabled` is true and `plugins.configs.<id>.enabled` is true. The
host copies each plugin into `<plugins.dir>/.shadow/` before loading it, so the directory must be
writable, and keeps a probe cache under `$TMPDIR/ay-pluginhost`.

- [examples/plugin](../examples/plugin/README.md): C, Go and Rust examples for each capability
- [ay-logbook](https://github.com/tanguc/ay-logbook): records every request and response
- [ay-bulkhead](https://github.com/tanguc/ay-bulkhead): seals one set of accounts off from another

## When a plugin does not load

A plugin that fails to load is skipped and the gateway keeps running, unless `plugins.require` lists
it. Look for `pluginhost: failed to load plugin <id> from <path>` in the log. Common causes:

- `plugin ABI version <n> is not supported`: the plugin was built for another ABI. Rebuild it against
  this release.
- `slice is not valid mach-o file` or an architecture mismatch: a Linux `.so`, or the wrong CPU.
- The file name is not `<id>.dylib` or `<id>-v<version>.dylib`.
- `plugins.configs.<id>.enabled` is not true.

If a plugin in `plugins.require` is missing or refuses its config, the process exits with
`required plugins are not active: <id>` and status 1. Fix the plugin file or its `enabled` flag, or
remove the ID from `plugins.require`.
