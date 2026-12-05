package management

import (
	"context"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	log "github.com/sirupsen/logrus"
	"github.com/tanguc/tosun-gateway/v8/internal/auth/copilot"
	"github.com/tanguc/tosun-gateway/v8/internal/misc"
	"github.com/tanguc/tosun-gateway/v8/internal/util"
	sdkAuth "github.com/tanguc/tosun-gateway/v8/sdk/auth"
)

func (h *Handler) requestCopilotToken(c *gin.Context) {
	state, errState := misc.GenerateRandomState()
	if errState != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to generate OAuth state"})
		return
	}
	sessionProxyURL := oauthSessionProxyURLFromContext(c)
	client := &http.Client{Timeout: 30 * time.Second}
	if cfg := h.oauthConfigWithProxy(sessionProxyURL); cfg != nil {
		util.SetProxy(&cfg.SDKConfig, client)
	}
	// the management UI signs in to github.com; GHE.com tenants use -copilot-login -copilot-host
	device, errStart := copilot.StartDeviceFlow(c.Request.Context(), client, copilot.GitHubHost)
	if errStart != nil {
		log.Errorf("Failed to start Copilot device flow: %s", redactSessionProxyInString(errStart.Error(), sessionProxyURL))
		c.JSON(http.StatusBadGateway, gin.H{"error": "failed to start device authorization flow"})
		return
	}

	device.ExpiresIn = min(device.ExpiresIn, int(oauthSessionTTL/time.Second))
	RegisterOAuthSessionWithProxy(state, copilot.Provider, sessionProxyURL)
	response := gin.H{
		"status": "ok", "state": state, "flow": "device",
		"url": device.VerificationURI, "user_code": device.UserCode, "expires_in": device.ExpiresIn,
	}
	bindOAuthSessionTarget(c, state, response)
	ctx := PopulateAuthContext(context.Background(), c)
	go func() {
		pollCtx, cancelPoll := context.WithCancel(ctx)
		defer cancelPoll()
		go watchOAuthSessionCancel(pollCtx, cancelPoll, state, copilot.Provider)

		record, errLogin := sdkAuth.CompleteCopilotDeviceLogin(pollCtx, client, copilot.GitHubHost, device)
		if errLogin != nil {
			if IsOAuthSessionPending(state, copilot.Provider) {
				log.Errorf("Copilot authentication failed: %s", redactSessionProxyInString(errLogin.Error(), sessionProxyURL))
				SetOAuthSessionError(state, "Authentication failed")
			}
			return
		}
		h.commitAndCompleteBuiltinOAuthSession(ctx, state, copilot.Provider, sessionProxyURL, record, "Failed to save token to file", false)
	}()

	c.JSON(http.StatusOK, response)
}
