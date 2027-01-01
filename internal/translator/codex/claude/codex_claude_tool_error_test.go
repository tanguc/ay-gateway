package claude

import (
	"strings"
	"testing"
)

func TestFailedToolResultSaysSo(t *testing.T) {
	for name, test := range map[string]struct{ content, path, want string }{
		"text":             {`"content":"no such file"`, "output", "Error: no such file"},
		"already says so":  {`"content":"Error: no such file"`, "output", "Error: no such file"},
		"exit code":        {`"content":"Exit code 1\nboom"`, "output", "Exit code 1\nboom"},
		"tool error tag":   {`"content":"<tool_use_error>denied</tool_use_error>"`, "output", "<tool_use_error>denied</tool_use_error>"},
		"no content":       {`"content":""`, "output", "Error: the tool call failed"},
		"missing content":  {`"x":1`, "output", "Error: the tool call failed"},
		"text block":       {`"content":[{"type":"text","text":"no such file"}]`, "output.0.text", "Error: no such file"},
		"image only":       {`"content":[{"type":"image","source":{"type":"base64","media_type":"image/png","data":"aGk="}}]`, "output.0.text", "Error: the tool call failed"},
		"image, then text": {`"content":[{"type":"image","source":{"type":"base64","media_type":"image/png","data":"aGk="}},{"type":"text","text":"bad"}]`, "output.1.text", "Error: bad"},
	} {
		for _, failed := range []string{"true", "false"} {
			items := codexInput(t, true, []string{
				`{"role":"assistant","content":[{"type":"tool_use","id":"call_1","name":"Bash","input":{}}]}`,
				`{"role":"user","content":[{"type":"tool_result","tool_use_id":"call_1","is_error":` + failed + `,` + test.content + `}]}`,
			})
			got := items[1].Get(test.path).String()
			if failed == "true" && got != test.want {
				t.Errorf("%s: %q, want %q", name, got, test.want)
			}
			if failed == "false" && strings.Contains(items[1].Raw, "the tool call failed") {
				t.Errorf("%s: a good result was marked as failed: %s", name, items[1].Raw)
			}
		}
	}
}
