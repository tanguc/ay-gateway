package gemini

import (
	. "github.com/tanguc/ay-gateway/internal/constant"
	"github.com/tanguc/ay-gateway/internal/interfaces"
	"github.com/tanguc/ay-gateway/internal/translator/translator"
)

func init() {
	translator.Register(
		Gemini,
		OpenAI,
		ConvertGeminiRequestToOpenAI,
		interfaces.TranslateResponse{
			Stream:     ConvertOpenAIResponseToGemini,
			NonStream:  ConvertOpenAIResponseToGeminiNonStream,
			TokenCount: GeminiTokenCount,
		},
	)
}
