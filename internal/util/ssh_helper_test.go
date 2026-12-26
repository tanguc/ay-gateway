package util

import (
	"errors"
	"net/http"
	"testing"
)

type noRequests struct{ t *testing.T }

func (n noRequests) RoundTrip(r *http.Request) (*http.Response, error) {
	n.t.Errorf("request to %s", r.URL)
	return nil, errors.New("no requests in this test")
}

func TestGetIPAddressAsksNoService(t *testing.T) {
	old := http.DefaultTransport
	http.DefaultTransport = noRequests{t}
	t.Cleanup(func() { http.DefaultTransport = old })
	if GetIPAddress() == "" {
		t.Fatal("no address")
	}
}
