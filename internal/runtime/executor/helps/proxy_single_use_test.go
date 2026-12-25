package helps

import (
	"testing"
	"time"

	"github.com/tanguc/ay-gateway/internal/config"
)

func TestSingleUseTransportDoesNotKeepItsConnection(t *testing.T) {
	tr := pooledProxyTransport("direct", &config.Config{}, nil)
	if tr == nil || tr.IdleConnTimeout <= 0 || tr.IdleConnTimeout > time.Second {
		t.Fatalf("transport = %+v, want an idle timeout of a second at most", tr)
	}
}
