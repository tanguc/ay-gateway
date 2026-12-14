package responses

import (
	. "github.com/tanguc/ay-gateway/internal/constant"
	"github.com/tanguc/ay-gateway/internal/interfaces"
	"github.com/tanguc/ay-gateway/internal/translator/translator"
	sdktranslator "github.com/tanguc/ay-gateway/sdk/translator"
)

func init() {
	translator.Register(
		OpenaiResponse,
		Antigravity,
		nil,
		interfaces.TranslateResponse{
			Stream:    ConvertAntigravityResponseToOpenAIResponses,
			NonStream: ConvertAntigravityResponseToOpenAIResponsesNonStream,
		},
	)
	sdktranslator.RegisterRequestEnvelope(
		sdktranslator.FormatOpenAIResponse,
		sdktranslator.FormatAntigravity,
		ConvertOpenAIResponsesRequestEnvelopeToAntigravity,
	)
}
