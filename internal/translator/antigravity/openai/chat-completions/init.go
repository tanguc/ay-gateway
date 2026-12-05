package chat_completions

import (
	. "github.com/tanguc/tosun-gateway/internal/constant"
	"github.com/tanguc/tosun-gateway/internal/interfaces"
	"github.com/tanguc/tosun-gateway/internal/translator/translator"
	sdktranslator "github.com/tanguc/tosun-gateway/sdk/translator"
)

func init() {
	translator.Register(
		OpenAI,
		Antigravity,
		nil,
		interfaces.TranslateResponse{
			Stream:    ConvertAntigravityResponseToOpenAI,
			NonStream: ConvertAntigravityResponseToOpenAINonStream,
		},
	)
	sdktranslator.RegisterRequestEnvelope(
		sdktranslator.FormatOpenAI,
		sdktranslator.FormatAntigravity,
		ConvertOpenAIRequestEnvelopeToAntigravity,
	)
}
