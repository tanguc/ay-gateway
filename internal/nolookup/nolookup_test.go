package nolookup

import (
	"context"
	"net"
	"net/netip"
	"os"
	"testing"
	"time"
)

func TestMain(m *testing.M) {
	Install()
	os.Exit(m.Run())
}

func TestANameGetsNoAnswerAndNoNameServerIsReached(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	before := Asked()
	start := time.Now()
	if ips, err := net.DefaultResolver.LookupNetIP(ctx, "ip", "new.example.com"); err == nil {
		t.Fatalf("new.example.com = %v, want no answer", ips)
	}
	if Asked() == before {
		t.Error("the lookup did not come by the resolver of the tests")
	}
	if took := time.Since(start); took > 2*time.Second {
		t.Errorf("the lookup took %s", took)
	}
}

func TestAnAddressAndLocalhostNeedNoNameServer(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	before := Asked()
	ips, err := net.DefaultResolver.LookupNetIP(ctx, "ip", "192.0.2.7")
	if err != nil || len(ips) != 1 || ips[0].Unmap() != netip.MustParseAddr("192.0.2.7") {
		t.Errorf("192.0.2.7 = %v, %v", ips, err)
	}
	if ips, err = net.DefaultResolver.LookupNetIP(ctx, "ip", "localhost"); err != nil || len(ips) == 0 || !ips[0].Unmap().IsLoopback() {
		t.Errorf("localhost = %v, %v", ips, err)
	}
	if Asked() != before {
		t.Error("a name server was wanted")
	}
}
