package live

import (
	"net"
	"os"
	"testing"

	"github.com/pion/ice/v4"
	"github.com/pion/webrtc/v4"
)

// a firewall that asks for each connection would ask at every run of the tests
func stayOnThisMachine(settings *webrtc.SettingEngine) {
	settings.SetICEMulticastDNSMode(ice.MulticastDNSModeDisabled)
	settings.SetIncludeLoopbackCandidate(true)
	settings.SetIPFilter(func(ip net.IP) bool { return ip != nil && ip.IsLoopback() })
}

func TestMain(m *testing.M) {
	tuneSettings = stayOnThisMachine
	os.Exit(m.Run())
}
