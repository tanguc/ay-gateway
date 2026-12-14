package helps

import (
	"strings"

	"github.com/tanguc/ay-gateway/internal/util"
	ayexecutor "github.com/tanguc/ay-gateway/sdk/ay/executor"
	sdktranslator "github.com/tanguc/ay-gateway/sdk/translator"
)

// IsNativeCodexRequest checks the client dialect for use inside Codex executors.
func IsNativeCodexRequest(body []byte, opts ayexecutor.Options) bool {
	for _, format := range []sdktranslator.Format{opts.SourceFormat, ayexecutor.ResponseFormatOrSource(opts)} {
		name := strings.TrimSpace(format.String())
		if !strings.EqualFold(name, sdktranslator.FormatCodex.String()) && !strings.EqualFold(name, sdktranslator.FormatOpenAIResponse.String()) {
			return false
		}
	}
	return util.IsCodexResponsesLiteRequest(body, opts.Headers)
}
