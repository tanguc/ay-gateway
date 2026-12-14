package gemini

import (
	. "github.com/tanguc/ay-gateway/internal/constant"
	"github.com/tanguc/ay-gateway/internal/interfaces"
	"github.com/tanguc/ay-gateway/internal/translator/translator"
)

func init() {
	translator.Register(
		Gemini,
		Antigravity,
		ConvertGeminiRequestToAntigravity,
		interfaces.TranslateResponse{
			Stream:     ConvertAntigravityResponseToGemini,
			NonStream:  ConvertAntigravityResponseToGeminiNonStream,
			TokenCount: GeminiTokenCount,
		},
	)
}
