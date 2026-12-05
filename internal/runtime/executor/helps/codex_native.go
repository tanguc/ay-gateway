package helps

import (
	"strings"

	"github.com/tanguc/tosun-gateway/internal/util"
	tosunexecutor "github.com/tanguc/tosun-gateway/sdk/tosun/executor"
	sdktranslator "github.com/tanguc/tosun-gateway/sdk/translator"
)

// IsNativeCodexRequest checks the client dialect for use inside Codex executors.
func IsNativeCodexRequest(body []byte, opts tosunexecutor.Options) bool {
	for _, format := range []sdktranslator.Format{opts.SourceFormat, tosunexecutor.ResponseFormatOrSource(opts)} {
		name := strings.TrimSpace(format.String())
		if !strings.EqualFold(name, sdktranslator.FormatCodex.String()) && !strings.EqualFold(name, sdktranslator.FormatOpenAIResponse.String()) {
			return false
		}
	}
	return util.IsCodexResponsesLiteRequest(body, opts.Headers)
}
