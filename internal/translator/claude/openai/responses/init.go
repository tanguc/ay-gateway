package responses

import (
	. "github.com/tanguc/tosun-gateway/v8/internal/constant"
	"github.com/tanguc/tosun-gateway/v8/internal/interfaces"
	"github.com/tanguc/tosun-gateway/v8/internal/translator/translator"
	sdktranslator "github.com/tanguc/tosun-gateway/v8/sdk/translator"
)

func init() {
	translator.Register(
		OpenaiResponse,
		Claude,
		nil,
		interfaces.TranslateResponse{
			Stream:    ConvertClaudeResponseToOpenAIResponses,
			NonStream: ConvertClaudeResponseToOpenAIResponsesNonStream,
		},
	)
	// The envelope form receives the request context, which carries the
	// upstream.claude.tool-search value the executor pinned for the request.
	sdktranslator.RegisterRequestEnvelope(
		sdktranslator.FormatOpenAIResponse,
		sdktranslator.FormatClaude,
		ConvertOpenAIResponsesRequestEnvelopeToClaude,
	)
}
