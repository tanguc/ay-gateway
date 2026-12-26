package registry

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/tanguc/ay-gateway/internal/netguard"
)

func TestCatalogSourceAtALinkLocalAddressIsNotAsked(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	for _, source := range []string{"http://169.254.169.254/latest/meta-data/", "http://[fe80::1]/models.json", "http://[fd00:ec2::254]/models.json"} {
		if _, err := readCatalogSource(ctx, source); !errors.Is(err, netguard.ErrAddress) {
			t.Errorf("%s: err = %v, want %v", source, err, netguard.ErrAddress)
		}
	}
}

func TestCatalogSourceRedirectIsCheckedAtEachHop(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	var served atomic.Int32
	last := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		served.Add(1)
		_, _ = w.Write([]byte("the list"))
	}))
	defer last.Close()
	to := last.URL
	first := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, to, http.StatusFound)
	}))
	defer first.Close()

	// a redirect to an address that is allowed is still followed
	data, err := readCatalogSource(ctx, first.URL)
	if err != nil || string(data) != "the list" {
		t.Fatalf("redirect to the other server: %q, %v", data, err)
	}

	to = "http://169.254.169.254/latest/meta-data/"
	if _, err := readCatalogSource(ctx, first.URL); !errors.Is(err, netguard.ErrAddress) {
		t.Fatalf("redirect to a metadata address: err = %v, want %v", err, netguard.ErrAddress)
	}
	if n := served.Load(); n != 1 {
		t.Fatalf("the allowed server answered %d times, want 1", n)
	}
}
