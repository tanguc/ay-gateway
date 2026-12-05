package responses

import (
	. "github.com/tanguc/tosun-gateway/internal/constant"
	"github.com/tanguc/tosun-gateway/internal/interfaces"
	"github.com/tanguc/tosun-gateway/internal/translator/translator"
)

func init() {
	translator.Register(
		OpenaiResponse,
		Codex,
		ConvertOpenAIResponsesRequestToCodex,
		interfaces.TranslateResponse{
			Stream:    ConvertCodexResponseToOpenAIResponses,
			NonStream: ConvertCodexResponseToOpenAIResponsesNonStream,
		},
	)
}
