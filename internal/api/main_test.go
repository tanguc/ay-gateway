package api

import (
	"os"
	"testing"

	"github.com/tanguc/ay-gateway/internal/nolookup"
)

// Saving an address looks its name up first. The tests save names like
// new.example.com, which must not go to the name servers of this machine.
func TestMain(m *testing.M) {
	nolookup.Install()
	os.Exit(m.Run())
}
