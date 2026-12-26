package adminpage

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

// With the lookups off, a name is still checked: one that leads to this
// machine at the gateway's own port is never asked.
func TestANameIsStillLookedUpInTests(t *testing.T) {
	before := nolookup.Asked()
	if !leadsAstray(t.Context(), "http://localhost:8317/v1", 8317) {
		t.Error("localhost at the gateway's own port is asked")
	}
	if leadsAstray(t.Context(), "https://new.example.com/v1", 8317) {
		t.Error("a name without an answer is refused")
	}
	if nolookup.Asked() == before {
		t.Error("the name did not come by the resolver of the tests")
	}
}
