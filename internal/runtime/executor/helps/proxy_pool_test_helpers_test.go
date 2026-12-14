package helps

import (
	"github.com/tanguc/ay-gateway/internal/config"
	ayauth "github.com/tanguc/ay-gateway/sdk/ay/auth"
)

// Pooling is configured per api-key credential, so tests opt in through the auth
// override instead of a global config block.
func poolEnabled() *ayauth.ProxyConnectionPoolOverride {
	enabled := true
	return &ayauth.ProxyConnectionPoolOverride{Enabled: &enabled}
}

func poolOptInAuth(id string) *ayauth.Auth {
	return &ayauth.Auth{ID: id, ProxyConnectionPool: poolEnabled()}
}

func poolAuth(id string, override *ayauth.ProxyConnectionPoolOverride) *ayauth.Auth {
	return &ayauth.Auth{ID: id, ProxyConnectionPool: override}
}

// poolBlock is the block with no fields: the opt-in that uses the defaults.
func poolBlock() *ayauth.ProxyConnectionPoolOverride {
	return &ayauth.ProxyConnectionPoolOverride{}
}

func testConfig() *config.Config { return &config.Config{} }
