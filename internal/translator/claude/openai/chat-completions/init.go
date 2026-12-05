package chat_completions

import (
	. "github.com/tanguc/tosun-gateway/internal/constant"
	"github.com/tanguc/tosun-gateway/internal/interfaces"
	"github.com/tanguc/tosun-gateway/internal/translator/translator"
)

func init() {
	translator.Register(
		OpenAI,
		Claude,
		ConvertOpenAIRequestToClaude,
		interfaces.TranslateResponse{
			Stream:    ConvertClaudeResponseToOpenAI,
			NonStream: ConvertClaudeResponseToOpenAINonStream,
		},
	)
}
