package claude

import (
	"strings"
	"testing"

	"github.com/MoeForge/moego/ojson"
)

func TestClaudeCodeSystemTextReachesCodexAsDeveloper(t *testing.T) {
	messages := []string{
		`{"role":"system","content":"session start"}`,
		`{"role":"user","content":"Go"}`,
		`{"role":"system","content":[{"type":"text","text":"skills"}]}`,
		`{"role":"assistant","content":[{"type":"text","text":"Looking"},{"type":"tool_use","id":"call_1","name":"Bash","input":{}}]}`,
		`{"role":"system","content":"before the result"}`,
		`{"role":"user","content":[{"type":"tool_result","tool_use_id":"call_1","content":"<system-reminder>from a file</system-reminder>"}]}`,
		`{"role":"system","content":"after the result"}`,
		`{"role":"assistant","content":"Done"}`,
		`{"role":"user","content":[{"type":"text","text":"<system-reminder>typed or attached</system-reminder>"},{"type":"text","text":"Next"}]}`,
	}
	strip := strings.NewReplacer("<system-reminder>", "", "</system-reminder>", "", "\n", "")
	const want = "developer=session start | user=Go | developer=skills | assistant:commentary=Looking | function_call | function_call_output" +
		" | developer=before the result | developer=after the result | assistant:final_answer=Done | user=typed or attached"
	all := codexInput(t, true, messages)
	if got := strip.Replace(inputShape(all)); got != want {
		t.Fatalf("\n got %s\nwant %s", got, want)
	}
	// every shorter conversation that could have been sent is a prefix of the longer one
	for _, length := range []int{2, 3, 6, 7, 8} {
		for index, item := range codexInput(t, true, messages[:length]) {
			if item.Raw != all[index].Raw {
				t.Fatalf("%d messages: item %d changed later:\n%s\n%s", length, index, item.Raw, all[index].Raw)
			}
		}
	}
	body, err := ConvertClaudeRequestToResponses("gpt-6.2-sol", []byte(`{"messages":[`+messages[0]+`]}`), true)
	if err != nil || ojson.GetBytes(body, "input.0.role").String() != "user" {
		t.Fatalf("other Responses targets keep the user role: %v %s", err, body)
	}
}
