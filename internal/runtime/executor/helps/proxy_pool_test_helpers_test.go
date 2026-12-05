package helps

import (
	"github.com/tanguc/tosun-gateway/v8/internal/config"
	tosunauth "github.com/tanguc/tosun-gateway/v8/sdk/tosun/auth"
)

// Pooling is configured per api-key credential, so tests opt in through the auth
// override instead of a global config block.
func poolEnabled() *tosunauth.ProxyConnectionPoolOverride {
	enabled := true
	return &tosunauth.ProxyConnectionPoolOverride{Enabled: &enabled}
}

func poolOptInAuth(id string) *tosunauth.Auth {
	return &tosunauth.Auth{ID: id, ProxyConnectionPool: poolEnabled()}
}

func poolAuth(id string, override *tosunauth.ProxyConnectionPoolOverride) *tosunauth.Auth {
	return &tosunauth.Auth{ID: id, ProxyConnectionPool: override}
}

// poolBlock is the block with no fields: the opt-in that uses the defaults.
func poolBlock() *tosunauth.ProxyConnectionPoolOverride {
	return &tosunauth.ProxyConnectionPoolOverride{}
}

func testConfig() *config.Config { return &config.Config{} }
