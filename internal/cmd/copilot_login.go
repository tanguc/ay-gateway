package cmd

import (
	"context"
	"fmt"

	log "github.com/sirupsen/logrus"
	"github.com/tanguc/tosun-gateway/v8/internal/auth/copilot"
	"github.com/tanguc/tosun-gateway/v8/internal/config"
	sdkauth "github.com/tanguc/tosun-gateway/v8/sdk/auth"
)

func DoCopilotLogin(cfg *config.Config, opts *LoginOptions) {
	if opts == nil {
		opts = &LoginOptions{}
	}
	_, path, err := newAuthManager().Login(context.Background(), copilot.Provider, cfg, &sdkauth.LoginOptions{NoBrowser: opts.NoBrowser, ProxyURL: opts.ProxyURL, Metadata: map[string]string{copilot.HostKey: opts.CopilotHost}})
	if err != nil {
		log.Errorf("Copilot authentication failed: %v", err)
		return
	}
	if path != "" {
		fmt.Printf("Authentication saved to %s\n", path)
	}
	fmt.Println("Copilot authentication successful!")
}
