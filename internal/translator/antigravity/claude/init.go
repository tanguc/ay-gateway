package claude

import (
	"context"

	"github.com/tanguc/tosun-gateway/internal/cache"
	. "github.com/tanguc/tosun-gateway/internal/constant"
	"github.com/tanguc/tosun-gateway/internal/interfaces"
	"github.com/tanguc/tosun-gateway/internal/translator/translator"
	sdktranslator "github.com/tanguc/tosun-gateway/sdk/translator"
)

func init() {
	translator.Register(
		Claude,
		Antigravity,
		nil,
		interfaces.TranslateResponse{
			Stream:     ConvertAntigravityResponseToClaude,
			NonStream:  ConvertAntigravityResponseToClaudeNonStream,
			TokenCount: ClaudeTokenCount,
		},
	)
	sdktranslator.RegisterRequestEnvelope(sdktranslator.FormatClaude, sdktranslator.FormatAntigravity, convertClaudeRequestEnvelopeToAntigravity)
}

func convertClaudeRequestEnvelopeToAntigravity(ctx context.Context, req sdktranslator.RequestEnvelope) sdktranslator.RequestEnvelope {
	var webSearch *bool
	if req.ModelInfo != nil && req.ModelInfo.NativeCapabilities != nil {
		webSearch = req.ModelInfo.NativeCapabilities.WebSearch
	}
	req.Body, req.Err = convertClaudeRequestToAntigravityWithWebSearchContext(cache.RequireSignatureCacheScope(ctx), req.Model, req.Body, req.Stream, webSearch)
	return req
}
