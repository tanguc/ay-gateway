package responses

import (
	"context"

	. "github.com/tanguc/tosun-gateway/internal/constant"
	"github.com/tanguc/tosun-gateway/internal/interfaces"
	"github.com/tanguc/tosun-gateway/internal/translator/common"
	"github.com/tanguc/tosun-gateway/internal/translator/translator"
	sdktranslator "github.com/tanguc/tosun-gateway/sdk/translator"
)

func init() {
	sdktranslator.RegisterRequestEnvelope(sdktranslator.FormatOpenAIResponse, sdktranslator.FormatOpenAI, func(ctx context.Context, req sdktranslator.RequestEnvelope) sdktranslator.RequestEnvelope {
		inline, _ := ctx.Value(common.InlineChatToolMediaKey{}).(bool)
		req.Body, req.Err = convertOpenAIResponsesRequestToOpenAIChatCompletions(req.Model, req.Body, req.Stream, inline)
		return req
	})
	translator.Register(
		OpenaiResponse,
		OpenAI,
		nil,
		interfaces.TranslateResponse{
			Stream:    ConvertOpenAIChatCompletionsResponseToOpenAIResponses,
			NonStream: ConvertOpenAIChatCompletionsResponseToOpenAIResponsesNonStream,
		},
	)
}
