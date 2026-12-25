# Install by hand

The [one-command installer](../README.md#quick-start) does all of this for you. Use this page to
install a release yourself, build from source, or see what each piece is.

If you already used the installer, don't follow the steps below on the same Mac: it keeps a record of
its own files and labels its LaunchAgent `com.tanguc.ay-gateway`, while this page uses
`local.ay-gateway`. Two services would compete for port 8317.

## Requirements

- macOS 12 or later, Apple silicon or Intel. Checked on Apple silicon only.
- `curl`, `tar`, `shasum` and `openssl`, all part of macOS.
- To build from source: Go 1.26.10 or newer (the `go` line in `go.mod`) and the Xcode Command Line
  Tools (`xcode-select --install`). The plugin loader uses cgo, so without a C compiler you get a
  binary that cannot load plugins.
- To sign in to a provider: a browser on the same Mac, or a way to open the printed URL.

## Get the binary

Everything goes under your home directory. No `sudo` is involved.

### From a release

Each [release](https://github.com/tanguc/ay-gateway/releases) has
`ay-gateway_<version>_darwin_aarch64.tar.gz` (Apple silicon), `ay-gateway_<version>_darwin_amd64.tar.gz`
(Intel), builds for Linux, FreeBSD and Windows, and `checksums.txt`. A macOS archive holds the
`ay-gateway` binary, `LICENSE`, `README.md` and `config.example.yaml`. These commands take the latest
release:

```sh
URL=https://github.com/tanguc/ay-gateway/releases/latest/download
ARCH=$(uname -m | sed 's/arm64/aarch64/; s/x86_64/amd64/')
mkdir -p ~/Downloads/ay-gateway && cd ~/Downloads/ay-gateway
curl -fsSL -o checksums.txt "$URL/checksums.txt"
FILE=$(awk '{print $2}' checksums.txt | grep "_darwin_$ARCH.tar.gz$")
curl -fsSLO "$URL/$FILE"
grep "$FILE" checksums.txt | shasum -a 256 -c -
```

The last command must print the file name and `OK`. If it prints anything else, stop and download
again.

```sh
mkdir -p extracted && tar -xzf "$FILE" -C extracted
mkdir -p ~/.local/bin
install -m 755 extracted/ay-gateway ~/.local/bin/ay-gateway
~/.local/bin/ay-gateway -h 2>&1 | head -1
```

That prints `ay-gateway Version: <version>, Commit: ..., BuiltAt: ...`. Add `~/.local/bin` to your
`PATH` if you want to type `ay-gateway` without the full path.

The binary is not notarized. Files fetched with `curl` carry no quarantine flag and run as is. If you
downloaded the archive in a browser instead, macOS marks it quarantined and Gatekeeper blocks the
binary. Clear the flag before the first run:

```sh
xattr -d com.apple.quarantine ~/.local/bin/ay-gateway
```

### From source

```sh
git clone https://github.com/tanguc/ay-gateway.git
cd ay-gateway
mkdir -p ~/.local/bin
go build -o ~/.local/bin/ay-gateway ./cmd/server
```

A first build downloads modules and takes a few minutes; later builds take seconds. To stamp a
version like the release builds do:

```sh
go build -ldflags "-s -w -X main.Version=$(git describe --tags --match 'v*' | sed s/^v//) -X main.Commit=$(git rev-parse --short HEAD) -X main.BuildDate=$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  -o ~/.local/bin/ay-gateway ./cmd/server
```

## Configure

The gateway reads one YAML file. It looks for `config.yaml` in the current directory unless you
pass `-config`. Under launchd the current directory is `/`, so always pass `-config` with an
absolute path. This guide keeps the file at `~/.config/ay-gateway/config.yaml`.

Create it with a fresh client key. The client key is what your tools send to the gateway; it is
not a provider credential.

```sh
mkdir -p ~/.config/ay-gateway ~/.local/share/ay-gateway/plugins
KEY=$(openssl rand -hex 24)
(umask 077 && cat > ~/.config/ay-gateway/config.yaml <<EOF
config-version: 8

server:
  host: "127.0.0.1"
  port: 8317

access:
  api-keys:
    - "$KEY"

oauth:
  auth-dir: "~/.ay-gateway"

plugins:
  enabled: true
  dir: "~/.local/share/ay-gateway/plugins"
EOF
)
chmod 600 ~/.config/ay-gateway/config.yaml
echo "client key: $KEY"
```

Keep the printed key; clients need it. You can read it again from the file.

- `server.host`: `127.0.0.1` listens on this Mac only. The default, an empty string, binds every
  interface, which you do not want on a laptop.
- `server.port`: 8317 by default.
- `access.api-keys`: the keys clients may send, as `Authorization: Bearer <key>` or `x-api-key`.
- `oauth.auth-dir`: where signed-in credentials and `kv.db` live. The default is `~/.ay-gateway`.
  A leading `~` is expanded to your home directory. Created on first start.
- `plugins.enabled` and `plugins.dir`: see [Plugins](plugins.md) for exactly what is read. Setting
  `enabled: true` with an empty directory is harmless. Use an absolute path or `~`; a relative
  path is resolved against the working directory, which is `/` under launchd.
- `management.secret-key`: leave unset to keep the management API off.

The gateway writes to this file itself: it adds `server.server-id` on the first start and replaces a
plain `management.secret-key` with its hash. Blank lines go, comments stay. The file must be writable
by you. [config.example.yaml](../config.example.yaml) documents every field; it is also in each
release archive.

## Run as a service

A LaunchAgent starts the gateway when you log in and restarts it if it exits. launchd does not
expand `~` or `$HOME` in a plist, so the heredoc below lets your shell write absolute paths.

```sh
mkdir -p ~/Library/LaunchAgents ~/Library/Logs/ay-gateway
cat > ~/Library/LaunchAgents/local.ay-gateway.plist <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>local.ay-gateway</string>
  <key>ProgramArguments</key>
  <array>
    <string>$HOME/.local/bin/ay-gateway</string>
    <string>-config</string>
    <string>$HOME/.config/ay-gateway/config.yaml</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>StandardOutPath</key>
  <string>$HOME/Library/Logs/ay-gateway/ay-gateway.out.log</string>
  <key>StandardErrorPath</key>
  <string>$HOME/Library/Logs/ay-gateway/ay-gateway.err.log</string>
</dict>
</plist>
EOF
plutil -lint ~/Library/LaunchAgents/local.ay-gateway.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/local.ay-gateway.plist
```

Day to day:

```sh
launchctl kickstart -k gui/$(id -u)/local.ay-gateway   # restart
launchctl print gui/$(id -u)/local.ay-gateway | grep -E 'state|pid'
launchctl bootout gui/$(id -u)/local.ay-gateway        # stop and unload
tail -f ~/Library/Logs/ay-gateway/ay-gateway.out.log
```

The gateway logs to stdout by default, so the interesting lines land in `ay-gateway.out.log`.
Errors that stop startup land in `ay-gateway.err.log` and the out log. The plist stays loaded across
logins; run `bootstrap` again after a `bootout`.

launchd jobs cannot read external or removable volumes without extra privacy permission. Keep the
binary, config, auth dir and plugin dir on the internal disk. If your home directory or `~/.local`
is a symlink onto an external volume, the agent will fail to start or read its files after a
reboot, before the volume mounts.

If you change the label, change the file name and the `launchctl` commands to match.

The service does not read your shell profile. If the gateway needs `HTTPS_PROXY` or similar variables,
add them under an `EnvironmentVariables` key in the plist, then `bootout` and `bootstrap` again, or set
`requests.proxy-url` in the config.

## Check it

```sh
curl -s http://127.0.0.1:8317/
KEY=$(awk '/api-keys:/{getline; gsub(/[ "-]/,""); print; exit}' ~/.config/ay-gateway/config.yaml)
curl -s http://127.0.0.1:8317/v1/models -H "Authorization: Bearer $KEY"
```

The first answers `"message":"ay-gateway Server"` without a key. The second lists models, and is empty
(`{"data":[],"object":"list"}`) until you sign in to a provider or add an API key (see [Providers](../README.md#providers)).

## Update

Releases: download and verify the new archive as in [From a release](#from-a-release), then replace the binary by renaming a new file over it (copying over a running signed binary
in place can make macOS kill it), and restart:

```sh
install -m 755 extracted/ay-gateway ~/.local/bin/ay-gateway.new
mv -f ~/.local/bin/ay-gateway.new ~/.local/bin/ay-gateway
launchctl kickstart -k gui/$(id -u)/local.ay-gateway
~/.local/bin/ay-gateway -h 2>&1 | head -1
```

From source: `git pull`, run the same `go build` as above to a `.new` file, then the `mv` and
`kickstart` lines.

Config, credentials and the plist stay as they are. Read the release notes first; a major step
such as 0.1 to 0.2 has its own notes in [migration-0.2.md](migration-0.2.md). Plugins
built against an older ABI must be rebuilt (see [Plugins](plugins.md)).

## Uninstall

Stop the service first, then remove what the install created.

```sh
launchctl bootout gui/$(id -u)/local.ay-gateway
rm -f ~/Library/LaunchAgents/local.ay-gateway.plist
rm -f ~/.local/bin/ay-gateway ~/.local/bin/ay-gateway.new
rm -rf ~/Library/Logs/ay-gateway
rm -rf ~/.local/share/ay-gateway
rm -rf ~/Downloads/ay-gateway
rm -rf "${TMPDIR:-/tmp}/ay-pluginhost"
```

What each line removes:

| Path | Content |
| --- | --- |
| `~/Library/LaunchAgents/local.ay-gateway.plist` | the LaunchAgent |
| `~/.local/bin/ay-gateway` | the binary |
| `~/Library/Logs/ay-gateway/` | service logs |
| `~/.local/share/ay-gateway/` | the plugin directory, including its `.shadow` copies |
| `~/Downloads/ay-gateway/` | the downloaded archive and extracted files |
| `$TMPDIR/ay-pluginhost/` | a plugin probe cache, only present if you used plugins |

These are kept, because they hold your data. Delete them yourself for a clean slate:

- `~/.config/ay-gateway/`: the config with your client keys. A `static/management.html` in it is the
  control panel a version before 0.11 downloaded. Nothing reads it any more.
- `~/.ay-gateway/`: the auth dir with your signed-in credentials and `kv.db`. Removing it signs
  every account out of the gateway; the accounts themselves are untouched.

## Permissions and sudo

A per-user install needs no `sudo` and no admin rights. The gateway listens on `127.0.0.1:8317`,
a port above 1023, and writes only under your home directory and the system temp directory.

`sudo` would only come in if you choose to:

- install into `/usr/local/bin` or another root-owned directory
- bind a port below 1024, for example 443 with TLS

Never run the gateway as root, with `sudo` or from a LaunchDaemon. It would create root-owned files
in your auth dir and config that the normal service then cannot read or update, and it loads
plugins, which are native code, into a root process. If you need a low port, keep the gateway on a
high port and put a reverse proxy or a port forward in front of it.
