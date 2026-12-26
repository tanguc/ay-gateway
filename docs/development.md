# Build and test

All commands run from the repository root. Timings are from an Apple silicon Mac with a warm Go
cache. The first run after a clone also downloads modules and compiles everything, which takes several minutes.

| Command | Time | Notes |
| --- | --- | --- |
| `go build ./cmd/server` | seconds | needs a C compiler for plugin support |
| `go vet ./...` | under 20 s | |
| `go test ./...` | about 1.5 min | 112 packages pass, 27 have no tests |
| `go test -race ./...` | 2.5 to 4 min | same packages, slower on a busy or cold machine |

The tests need no credentials, Docker or internet access; they pass with outbound traffic blocked.
The packages whose code looks a name up before it saves an address (`internal/api`, `internal/adminpage`) call
`nolookup.Install()` in `TestMain`, so a name in a test gets no answer and no name server of the machine is asked.

The example modules under `examples/` are separate Go modules, so `./...` at the root does not
cover them. Run their tests from inside each one:

```sh
for d in examples/realtime-openai-go examples/plugin/executor/go \
  examples/plugin/request-lifecycle/go examples/plugin/claude-web-search-router/go; do
  (cd "$d" && go test ./...)
done
```

This takes a few seconds once the modules are cached. The C and Rust plugin examples are built with
`make -C examples/plugin build` and need `cmake` and `cargo`; they have no tests of their own.
The Go ones build with `go build -buildmode=c-shared` inside their `go/` directory.

Some tests listen on loopback ports and write to temporary directories. They pick free ports and
clean up after themselves.

## Versioning

ay-gateway follows semantic versioning, starting at 0.1.0. The Go module path is
`github.com/tanguc/ay-gateway`. Release builds set the version with
`-ldflags "-X main.Version=<version>"`; the binary prints it at startup, with `-version` and with `-h`. The version
has no leading `v`: the tag `v0.11.0` gives `0.11.0` in the release binaries and in the Docker image, whose build
takes the `v` off. A build that is given no version, like `go build ./cmd/server` or `docker build .`, says `dev`.

Upgrading from 0.1: see [migration-0.2.md](migration-0.2.md).
