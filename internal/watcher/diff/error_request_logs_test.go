package diff

import (
	"testing"

	"github.com/tanguc/ay-gateway/internal/config"
)

func TestBuildConfigChangeDetailsErrorRequestLogs(t *testing.T) {
	off, on := &config.Config{}, &config.Config{ErrorRequestLogs: true}
	for _, tc := range []struct {
		old, new *config.Config
		want     string
	}{
		{off, on, "error-request-logs: false -> true"},
		{on, off, "error-request-logs: true -> false"},
	} {
		changes := BuildConfigChangeDetails(tc.old, tc.new)
		if len(changes) != 1 || changes[0] != tc.want {
			t.Fatalf("changes = %v, want [%s]", changes, tc.want)
		}
	}
}
