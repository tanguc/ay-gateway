// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package clientapp

import (
	"fmt"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"
)

func headers(lines ...string) http.Header {
	h := http.Header{}
	for _, line := range lines {
		name, value, _ := strings.Cut(line, ": ")
		h.Add(name, value)
	}
	return h
}

func (a App) String() string {
	out := a.ID + " " + a.Kind
	for _, part := range [][2]string{{" v", a.Version}, {" ", a.Mode}, {" as ", a.Claims}} {
		if part[1] != "" {
			out += part[0] + part[1]
		}
	}
	return out
}

// The headers are put together from the source code of the programs, not taken
// from real requests.
var examples = []struct{ headers, want string }{
	{"User-Agent: claude-cli/2.1.358 (external, cli)|x-app: cli|X-Stainless-Lang: js", "claude-code coding-agent v2.1.358 interactive"},
	{"User-Agent: claude-cli/2.1.358 (external, sdk-cli)", "claude-code coding-agent v2.1.358 headless"},
	{"User-Agent: claude-cli/2.1.358 (external, cli, workload/cron)", "claude-code coding-agent v2.1.358 headless"},
	{"User-Agent: claude-cli/2.1.358 (external, claude-vscode, agent-sdk/0.3.358)", "claude-code coding-agent v2.1.358 interactive"},
	{"User-Agent: claude-cli/2.1.358 (external, claude-code-github-action)", "claude-code coding-agent v2.1.358 ci"},
	{"User-Agent: claude-cli/2.1.358 (external, remote)", "claude-code coding-agent v2.1.358"},
	{"User-Agent: claude-cli/2.1.358 (external, sdk-ts, agent-sdk/0.3.358, client-app/my-app/1.0.0)|x-client-app: my-app/1.0.0", "claude-agent-sdk sdk v2.1.358"},
	{"User-Agent: claude-cli/2.1.358 (external, sdk-py, agent-sdk/0.2.0)", "claude-agent-sdk sdk v2.1.358"},
	{"User-Agent: claude-cli/2.1.358 (external, claude-desktop-3p)", "claude-desktop desktop v2.1.358 interactive"},
	{"User-Agent: claude-cli/2.1.358 (external, local-agent)", "claude-desktop desktop v2.1.358 interactive"},
	{"User-Agent: claude-cli/2.1.358 (external, sdk-ts, agent-sdk/0.3.358, workload/cron)", "claude-agent-sdk sdk v2.1.358 headless"},
	{"User-Agent: codex_work_web/0.180.0 (Ubuntu 24.04; x86_64)", "codex coding-agent v0.180.0 interactive"},
	{"originator: codex_work_mobile", "codex coding-agent interactive"},
	{"User-Agent: OpenAI/2.6.0 (.NET 8.0.1; Ubuntu 24.04)", "openai-dotnet sdk v2.6.0"},
	{"User-Agent: my app OpenAI/2.6.0 (.NET 8.0.1; Ubuntu 24.04)", "openai-dotnet sdk v2.6.0"},
	{"User-Agent: Wget/1.25.0", "wget script v1.25.0"},
	{"User-Agent: Bun/1.3.4", "bun-fetch script v1.3.4"},
	{"User-Agent: codex-tui/0.180.0 (Mac OS 26.0.0; arm64) iTerm.app/3.6 (codex-tui; 0.180.0)|originator: codex-tui", "codex coding-agent v0.180.0 interactive"},
	{"User-Agent: codex_exec/0.180.0 (Ubuntu 24.04; x86_64) unknown (codex_exec; 0.180.0)|originator: codex_exec", "codex coding-agent v0.180.0 headless"},
	{"User-Agent: codex_vscode/0.180.0 (Mac OS 26.0.0; arm64)", "codex coding-agent v0.180.0 interactive"},
	{"User-Agent: codex_github_action/0.180.0 (Ubuntu 24.04; x86_64)", "codex coding-agent v0.180.0 ci"},
	{"User-Agent: codex_cli_rs/0.180.0 (Mac OS 26.0.0; arm64)", "codex coding-agent v0.180.0"},
	{"User-Agent: Codex Desktop/0.180.0 (Mac OS 26.0.0; arm64)", "codex-desktop desktop v0.180.0 interactive"},
	{"User-Agent: codex_sdk_ts/0.180.0 (Mac OS 26.0.0; arm64)", "codex-sdk sdk v0.180.0"},
	{"originator: codex-tui", "codex coding-agent interactive"},
	{"originator: codex_exec", "codex coding-agent headless"},
	{"originator: codex_github_action", "codex coding-agent ci"},
	{"originator: codex_work_desktop", "codex-desktop desktop interactive"},
	{"originator: codex_python_sdk", "codex-sdk sdk"},
	{"originator: codex_cli_rs", "codex coding-agent"},
	{"originator: pi", "pi coding-agent"},
	{"originator: cline", "cline ide"},
	{"originator: crush", "crush coding-agent"},
	{"originator: goose", "goose coding-agent"},
	{"originator: openclaw", "openclaw automation"},
	{"originator: hermes-agent", "hermes-agent coding-agent"},
	{"User-Agent: GeminiCLI/0.74.1/gemini-3-pro (darwin; arm64; terminal)|x-goog-api-client: google-genai-sdk/1.30.0 gl-node/v22.12.0", "gemini-cli coding-agent v0.74.1"},
	{"User-Agent: GeminiCLI/0.74.1/gemini-3-pro (linux; x64; GitHub)", "gemini-cli coding-agent v0.74.1 ci"},
	{"User-Agent: CloudCodeVSCode/0.74.1 (aidev_client; os_type=darwin; os_version=26; arch=arm64; host_path=/Users/person/x; proxy_client=geminicli)", "gemini-cli coding-agent v0.74.1"},
	{"User-Agent: opencode/latest/1.19.6/cli ai-sdk/provider-utils/4.0.33 runtime/bun/1.3.0|x-opencode-session-id: ses_example", "opencode coding-agent v1.19.6"},
	{"User-Agent: ai-sdk/provider-utils/4.0.33|x-opencode-session-id: ses_example", "opencode coding-agent"},
	{"User-Agent: Kilo-Code/7.11.3|X-Title: Kilo Code", "kilo-code coding-agent v7.11.3"},
	{"User-Agent: kilo/latest/7.11.3/cli", "kilo-code coding-agent v7.11.3"},
	{"X-Title: Kilo Code", "kilo-code coding-agent"},
	{"User-Agent: Cline/4.1.30", "cline ide v4.1.30"},
	{"X-Title: Cline", "cline ide"},
	{"User-Agent: RooCode/3.54.0|X-Title: Roo Code", "roo-code ide v3.54.0"},
	{"X-Title: Roo Code", "roo-code ide"},
	{"user-agent: Continue-CLI/1.5.47|x-continue-unique-id: 0", "continue coding-agent v1.5.47"},
	{"x-continue-unique-id: 0", "continue coding-agent"},
	{"User-Agent: Zed/1.33.0 (macos; aarch64)", "zed ide v1.33.0"},
	{"User-Agent: Charm-Crush/1.2.1 (https://charm.land/crush)|X-Title: Crush", "crush coding-agent v1.2.1"},
	{"X-Title: Crush", "crush coding-agent"},
	{"User-Agent: QwenCode/0.31.1 (darwin; arm64)", "qwen-code coding-agent v0.31.1"},
	{"User-Agent: claude-cli/0.31.1 (external, cli)|x-app: cli", "qwen-code coding-agent v0.31.1 as claude-code"},
	{"User-Agent: pi/1.11.0 (darwin; node/v22.12.0; arm64)", "pi coding-agent v1.11.0"},
	{"User-Agent: claude-code/2.1.0 (external, cli)|x-app: cli", "hermes-agent coding-agent as claude-code"},
	{"User-Agent: codex_cli_rs/0.0.0 (Hermes Agent)|originator: codex_cli_rs", "hermes-agent coding-agent as codex"},
	{"User-Agent: HermesAgent/1.1.1", "hermes-agent coding-agent v1.1.1"},
	{"User-Agent: GitHubCopilotChat/0.43.0", "copilot-chat ide v0.43.0"},
	{"User-Agent: open-webui/0.14.3", "open-webui chat v0.14.3"},
	{"HTTP-Referer: https://openwebui.com/|X-Title: Open WebUI", "open-webui chat"},
	{"User-Agent: Python/3.12 aiohttp/3.11.0|X-OpenWebUI-User-Id: 7", "open-webui chat"},
	{"User-Agent: Python/3.12 aiohttp/3.11.0|X-OpenWebUI-Chat-Id: 7", "open-webui chat"},
	{"HTTP-Referer: https://librechat.ai|X-Title: LibreChat", "librechat chat"},
	{"User-Agent: LibreChat/0.9.0", "librechat chat v0.9.0"},
	{"User-Agent: OpenAI/JS 7.82.1|openai-platform: org-qkmJQuJ2WnvoIKMr2UJwIJkZ", "n8n automation"},
	{"User-Agent: litellm/1.115.1", "litellm automation v1.115.1"},
	{"User-Agent: langchain-anthropic/1.9.3", "langchain sdk v1.9.3"},
	{"User-Agent: llama-index/0.14.26", "llama-index sdk v0.14.26"},
	{"User-Agent: ai-sdk/anthropic/3.0.111 ai-sdk/provider-utils/4.0.33 runtime/node.js/v22.12.0", "vercel-ai-sdk sdk v3.0.111"},
	{"User-Agent: ai-sdk-anthropic/4.0.128 ai-sdk-provider-utils/5.0.99 node.js/22", "vercel-ai-sdk sdk v4.0.128"},
	{"User-Agent: Anthropic/Python 2.25.0", "anthropic-python sdk v2.25.0"},
	{"User-Agent: AsyncAnthropic/Python 2.25.0", "anthropic-python sdk v2.25.0"},
	{"User-Agent: Anthropic/JS 1.25.0", "anthropic-js sdk v1.25.0"},
	{"User-Agent: Anthropic/Go 1.2.0", "anthropic-go sdk v1.2.0"},
	{"User-Agent: AnthropicClientImpl/Java 3.27.0", "anthropic-java sdk v3.27.0"},
	{"User-Agent: AnthropicClient/C# 13.25.0", "anthropic-csharp sdk v13.25.0"},
	{"User-Agent: Anthropic::Client/Ruby 2.25.0", "anthropic-ruby sdk v2.25.0"},
	{"User-Agent: OpenAI/Python 3.76.1|X-Stainless-Lang: python", "openai-python sdk v3.76.1"},
	{"User-Agent: AsyncAzureOpenAI/Python 3.76.1", "openai-python sdk v3.76.1"},
	{"User-Agent: AzureOpenAI/JS 7.82.1", "openai-js sdk v7.82.1"},
	{"User-Agent: OpenAI/Go 4.16.1", "openai-go sdk v4.16.1"},
	{"User-Agent: OpenAIClientAsyncImpl/Java 4.1.0", "openai-java sdk v4.1.0"},
	{"User-Agent: OpenAI::Client/Ruby 0.30.0", "openai-ruby sdk v0.30.0"},
	{"User-Agent: my-program|X-Stainless-Lang: js", "official-sdk sdk"},
	{"User-Agent: google-genai-sdk/1.30.0 gl-python/3.12", "google-genai sdk v1.30.0"},
	{"User-Agent: curl/8.7.1", "curl script v8.7.1"},
	{"User-Agent: python-requests/2.34.2", "python-requests script v2.34.2"},
	{"User-Agent: python-httpx/0.28.1", "python-httpx script v0.28.1"},
	{"User-Agent: Python/3.12 aiohttp/3.11.0", "python-aiohttp script v3.11.0"},
	{"User-Agent: axios/1.9.0", "axios script v1.9.0"},
	{"User-Agent: node", "node-fetch script"},
	{"User-Agent: Go-http-client/1.1", "go-http-client script"},
}

func TestEveryRuleHasAnExample(t *testing.T) {
	used := map[int]bool{}
	for _, ex := range examples {
		h := headers(strings.Split(ex.headers, "|")...)
		if got := Identify(h); got.String() != ex.want || got.By != ByHeader {
			t.Errorf("%s\n got %v by %s\nwant %s", ex.headers, got, got.By, ex.want)
		}
		for i := range builtIn {
			if v := value(h, builtIn[i].Header); v != "" && builtIn[i].match.MatchString(v) {
				used[i] = true
				break
			}
		}
	}
	for i, r := range rules {
		if !used[i] && r.App != Unknown {
			t.Errorf("no example for %s %s", r.Header, r.Pattern)
		}
		if r.App != Unknown && (CleanName(r.App) != r.App || !slices.Contains(Kinds, r.Kind) || r.Kind != KindOf(r.App)) {
			t.Errorf("%s: %s is not a name with one kind", r.App, r.Kind)
		}
	}
	for _, r := range promptRules {
		if CleanName(r.App) != r.App || r.Kind != KindOf(r.App) {
			t.Errorf("%s: %s is not a name with one kind", r.App, r.Kind)
		}
	}
}

func TestUnknownProgramsKeepNothingPrivate(t *testing.T) {
	name := regexp.MustCompile(`^unknown:(?:[a-z][a-z0-9_-]{0,31}:)?[0-9a-f]{8}$`)
	for _, tc := range []struct{ agent, product, version string }{
		{"acme-tool/1.2.3 (host person-mac.acme.test; /Users/person)", "acme-tool", "1.2.3"},
		{"AcmeTool/v2.0-beta.1", "acmetool", "2.0-beta.1"},
		{"claude-cli/2.1.322", "claude-cli", "2.1.322"},
		{"acme-tool/person@acme.test", "acme-tool", ""},
		{"acme-tool/1a2b3c4d5e6f", "acme-tool", ""},
		{"person@acme.test/1.0", "", ""}, {"/Users/person/tool/1.0", "", ""}, {"person-mac.acme.test/1.0", "", ""},
		{"build-20260310/1.0", "", ""}, {"tool of person/1.0", "", ""}, {strings.Repeat("a", 33) + "/1.0", "", ""}, {"", "", ""}, {"\x00\xff/1", "", ""},
	} {
		app := Identify(http.Header{"User-Agent": {tc.agent}, "X-Acme": {"secret"}})
		product := ""
		if parts := strings.Split(app.ID, ":"); len(parts) == 3 {
			product = parts[1]
		}
		if !name.MatchString(app.ID) || product != tc.product || app.Version != tc.version || app.Kind != Unknown || app.By != "" {
			t.Errorf("%q = %+v", tc.agent, app)
		}
	}
	if app := Identify(headers("User-Agent: claude-cli/2.1.322")); app.Claims != "claude-code" {
		t.Errorf("%+v", app)
	}
}

func TestAskModelNamesTheAgent(t *testing.T) {
	agent := http.Header{"User-Agent": {"claude-code/2.1.0 (cli)"}}
	for _, tc := range []struct {
		name string
		h    http.Header
		want string
	}{
		{"claude-code", nil, "ask_model:claude-code"},
		{"Codex MCP Client", nil, "ask_model:codex"},
		{"cursor-vscode", nil, "ask_model:cursor-vscode"},
		{"/Users/ada/tool", nil, "ask_model"},
		{"", agent, "ask_model:claude-code"},
		{"", http.Header{"User-Agent": {"Go-http-client/1.1"}}, "ask_model"},
		{"", nil, "ask_model"},
	} {
		app := AskModel(tc.name, tc.h)
		if app.ID != tc.want || KindOf(app.ID) != app.Kind {
			t.Errorf("%q %v = %+v", tc.name, tc.h, app)
		}
	}
}

func TestFingerprints(t *testing.T) {
	id := func(body string, lines ...string) string { return Identify(headers(lines...)).look([]byte(body)).ID }
	const tools = `{"tools":[{"name":"b"},{"name":"a"},{"name":"mcp__x__y"}]}`
	same := id(tools, "User-Agent: acme/1", "X-Acme: 1")
	for _, other := range []string{
		id(`{"model":"m","tools":[{"name":"a"},{"name":"b"}],"system":"other"}`, "User-Agent: acme/2", "X-Acme: 2", "Content-Type: application/json"),
		id(tools, "User-Agent: acme/1 (x)", "X-Acme: 1", "Cf-Ray: 1", "X-Forwarded-For: 192.0.2.1", "Authorization: Bearer x", "Traceparent: 1"),
	} {
		if other != same {
			t.Errorf("%s and %s", same, other)
		}
	}
	for _, other := range []string{id(tools, "User-Agent: acme/1"), id(tools, "User-Agent: other/1", "X-Acme: 1"), id(`{}`, "User-Agent: acme/1", "X-Acme: 1")} {
		if other == same {
			t.Errorf("%s is that of another", other)
		}
	}
}

func TestOwnRules(t *testing.T) {
	defer SetRules(nil)
	SetRules([]Rule{{Header: "x-acme-tool", Pattern: `^tool ([0-9.]+)`, App: "acme-tool", Kind: "automation"}, {Header: "User-Agent", Pattern: "^my-claude", App: "claude-code"}, {Header: "User-Agent", Pattern: "^curl", App: "acme-script"}})
	for lines, want := range map[string]string{"X-Acme-Tool: Tool 1.2|User-Agent: curl/8": "acme-tool automation v1.2", "User-Agent: my-claude": "claude-code coding-agent",
		"User-Agent: curl/8": "acme-script unknown"} {
		if got := Identify(headers(strings.Split(lines, "|")...)); got.String() != want || got.By != ByRule {
			t.Errorf("%s = %v by %s", lines, got, got.By)
		}
		// no prompt changes what an owner said
		if got := Identify(headers(strings.Split(lines, "|")...)).Refine(nil, "key", "", []byte(`{"system":"You are Cline"}`)); got.By != ByRule {
			t.Errorf("%s became %v", lines, got)
		}
	}
	if KindOf("acme-tool") != "automation" || KindOf("claude-code") != "coding-agent" {
		t.Error("kinds")
	}
	good := Rule{Header: "X-Acme", Pattern: "^a", App: "acme", Kind: "script"}
	if err := Check(good); err != nil {
		t.Error(err)
	}
	for name, change := range map[string]func(*Rule){
		"no header": func(r *Rule) { r.Header = "" }, "bad header": func(r *Rule) { r.Header = "X Acme:" }, "key": func(r *Rule) { r.Header = "x-api-key" },
		"no pattern": func(r *Rule) { r.Pattern = "" }, "bad pattern": func(r *Rule) { r.Pattern = "(" }, "long pattern": func(r *Rule) { r.Pattern = strings.Repeat("a", 201) },
		"no name": func(r *Rule) { r.App = "" }, "bad name": func(r *Rule) { r.App = "Acme Tool" }, "unknown": func(r *Rule) { r.App = Unknown }, "kind": func(r *Rule) { r.Kind = "robot" },
	} {
		bad := good
		change(&bad)
		if err := Check(bad); err == nil || strings.Contains(err.Error(), "acme") {
			t.Errorf("%s: %v", name, err)
		}
	}
}

func anthropicBody(system string, tools ...string) string {
	return bodyOf(`{"model":"m","messages":[{"role":"user","content":"You are Cline"}],"system":`+system+`,"tools":[%s]}`, `{"name":%q}`, tools)
}

func bodyOf(form, tool string, names []string) string {
	list := make([]string, len(names))
	for i, name := range names {
		list[i] = fmt.Sprintf(tool, name)
	}
	return fmt.Sprintf(form, strings.Join(list, ","))
}

func TestPrompts(t *testing.T) {
	const sdkAgent, oauth = "User-Agent: Anthropic/JS 1.25.0", "User-Agent: claude-cli/2.1.322"
	billing := `{"type":"text","text":"x-anthropic-billing-header: cc_version=2.1.358.abc; cc_entrypoint=cli;"}`
	claude := `{"type":"text","text":"You are Claude Code, Anthropic's official CLI for Claude."}`
	for _, tc := range []struct{ agent, body, want string }{
		{sdkAgent, anthropicBody(`[`+billing+`,`+claude+`]`, "Bash"), "claude-code"},
		{sdkAgent, anthropicBody(`"x"`, "NotebookEdit", "TodoWrite"), "claude-code"},
		{sdkAgent, anthropicBody(`"You are a Claude agent, built on Anthropic's Claude Agent SDK."`), "claude-agent-sdk"},
		{sdkAgent, anthropicBody(`"You are Claude Code, Anthropic's official CLI for Claude, running within the Claude Agent SDK."`), "claude-agent-sdk"},
		{sdkAgent, `{"input":[{"type":"additional_tools","tools":[{"type":"function","name":"exec_command"}]},{"role":"developer","content":[{"type":"input_text","text":"You are Codex, an agent based on GPT-6."}]}]}`, "codex"},
		{sdkAgent, `{"input":[{"type":"additional_tools","tools":[{"type":"function","name":"exec_command"},{"name":"write_stdin"}]},{"role":"user","content":"x"}]}`, "codex"},
		{sdkAgent, `{"instructions":"You are GPT-5.6 running in the Codex CLI, a terminal"}`, "codex"},
		{sdkAgent, `{"systemInstruction":{"parts":[{"text":"You are Gemini CLI, an interactive CLI agent specializing in software engineering tasks."}]}}`, "gemini-cli"},
		{sdkAgent, `{"tools":[{"functionDeclarations":[{"name":"run_shell_command"},{"name":"replace"}]}]}`, "gemini-cli"},
		{sdkAgent, `{"request":{"tools":[{"functionDeclarations":[{"name":"run_shell_command"},{"name":"save_memory"},{"name":"write_todos"}]}]}}`, "gemini-cli"},
		{sdkAgent, anthropicBody(`"You are Qwen Code, an agent"`), "qwen-code"},
		{sdkAgent, anthropicBody(`"x"`, "todo_write", "run_shell_command"), "qwen-code"},
		{sdkAgent, anthropicBody(`"You are a personal assistant running inside OpenClaw."`), "openclaw"},
		{oauth, anthropicBody(`[` + claude + `,{"type":"text","text":"You are a personal assistant running inside OpenClaw."}]`), "openclaw as claude-code"},
		{oauth, anthropicBody(`[`+claude+`,{"type":"text","text":"You are a coding assistant running inside pi, a tool"}]`, "Read", "TodoWrite"), "pi as claude-code"},
		{oauth, anthropicBody(`[`+claude+`]`, "TodoWrite", "NotebookEdit"), "unknown:claude-cli:" + "*"},
		{sdkAgent, `{"messages":[{"role":"system","content":"You are Hermes Agent, built by Nous Research."}]}`, "hermes-agent"},
		{sdkAgent, bodyOf(`{"tools":[%s]}`, `{"type":"function","function":{"name":%q}}`, []string{"skill_view", "session_search"}), "hermes-agent"},
		{sdkAgent, anthropicBody(`"You are Cline, an AI coding agent."`), "cline"},
		{sdkAgent, anthropicBody(`"x"`, "run_commands", "read_files"), "anthropic-js"}, // two common names
		{sdkAgent, `{"messages":[{"role":"system","content":"You are opencode, an interactive CLI tool"}]}`, "opencode"},
		{sdkAgent, anthropicBody(`"x"`, "agent_manager", "todowrite", "webfetch"), "kilo-code"},
		{sdkAgent, anthropicBody(`"x"`, "todowrite", "webfetch"), "opencode"},
		{sdkAgent, anthropicBody(`"You are Kilo Code, x"`), "kilo-code"},
		{sdkAgent, anthropicBody(`"You are Roo, x"`), "roo-code"},
		{sdkAgent, anthropicBody(`"You are root on this machine"`), "anthropic-js"},
		{sdkAgent, anthropicBody(`"You are Crush, x"`), "crush"},
		{sdkAgent, `{"messages":[{"role":"system","content":"You are a general-purpose AI agent called goose, created by AAIF"}]}`, "goose"},
		{sdkAgent, anthropicBody(`"You are the Zed coding agent running inside the Zed editor."`), "zed"},
		{sdkAgent, `{"messages":[{"role":"system","content":"You are the GitHub Copilot CLI, a terminal assistant built by GitHub."}]}`, "copilot-cli"},
		{sdkAgent, anthropicBody(`"You are an expert AI programming assistant, working with a user in the VS Code editor."`), "copilot-chat"},
		{sdkAgent, anthropicBody(`"<important_rules>\n  You are in agent mode."`), "continue"},
		{sdkAgent, `{"messages":[{"role":"system","content":"Act as an expert software developer.\nAlways use best practices"}]}`, "aider"},
		{sdkAgent, anthropicBody(`"Act as an expert software developer."`, "search"), "anthropic-js"},
		{sdkAgent, anthropicBody(`"Answer like this: You are Cline"`), "anthropic-js"}, // not at the start
		{sdkAgent, `{"messages":[{"role":"user","content":"You are Cline"},{"role":"system","content":"You are Cline"}]}`, "anthropic-js"},
		{"User-Agent: Cline/4", anthropicBody(`"You are Roo"`), "cline"}, // the headers say it already
		{"X-Nothing: 1", anthropicBody(`"You are goose, x"`), "goose"},
		{sdkAgent, `[1,2`, "anthropic-js"}, {sdkAgent, `{"system":7,"tools":{"a":[]},"messages":"x"}`, "anthropic-js"},
	} {
		got := Identify(headers(tc.agent)).Refine(headers(tc.agent), "key", tc.body, []byte(tc.body))
		shown := got.ID
		if got.Claims != "" && got.Kind != Unknown {
			shown += " as " + got.Claims
		}
		if want, rest := strings.CutSuffix(tc.want, "*"); shown != tc.want && !(rest && strings.HasPrefix(shown, want)) {
			t.Errorf("%s\n%.300s\n got %s, want %s", tc.agent, tc.body, shown, tc.want)
		}
	}
}

func TestThePromptIsReadOncePerSession(t *testing.T) {
	h := headers("User-Agent: OpenAI/JS 1.0")
	first := Identify(h).Refine(h, "key-1", "session-1", []byte(`{"system":"You are Cline"}`))
	other := []byte(`{"system":"You are Roo"}`)
	if again := Identify(h).Refine(h, "key-1", "session-1", other); first.ID != "cline" || again != first {
		t.Errorf("%v, then %v", first, again)
	}
	for _, id := range [][2]string{{"key-1", "session-2"}, {"key-2", "session-1"}} {
		if got := Identify(h).Refine(h, id[0], id[1], other); got.ID != "roo-code" {
			t.Errorf("%v = %v", id, got)
		}
	}
	for i := range 2 * maxLooked {
		Identify(h).Refine(h, "key", fmt.Sprint(i), other)
	}
	if n := len(looked.apps); n > maxLooked {
		t.Errorf("%d are kept", n)
	}
}

func TestWithoutASessionEachRequestIsLookedAt(t *testing.T) {
	for _, tc := range [][4]string{{"User-Agent: OpenAI/Python 2.0", `{"messages":[{"role":"system","content":"Act as an expert software developer."}]}`, "aider", "openai-python"},
		{"User-Agent: curl/8.0", anthropicBody(`"You are Claude Code, Anthropic's official CLI for Claude."`), "claude-code", "curl"}} {
		h := headers(tc[0])
		if got := Identify(h).Refine(h, "key", "", []byte(tc[1])); got.ID != tc[2] {
			t.Errorf("%s = %v", tc[1], got)
		}
		if got := Identify(h).Refine(h, "key", "", []byte(`{"messages":[{"role":"user","content":"x"}]}`)); got.ID != tc[3] {
			t.Errorf("after %s: %v", tc[2], got)
		}
	}
}

// Nothing is followed deeper than the forms go, and any body takes little time.
func TestHostileBodies(t *testing.T) {
	const size = 30 << 20
	fill := func(start, part, end string) string {
		return start + strings.Repeat(part, (size-len(start)-len(end))/len(part)) + end
	}
	bodies := map[string]string{}
	for _, open := range []string{`{"request":`, `{"messages":[{"tools":[`, `{"input":[{"role":"system","content":[`, `{"tools":[{"function":`, `{"tools":[{"functionDeclarations":[`, `{"tools":`,
		`{"systemInstruction":{"parts":`, `{"system":[`, `[`, `{"a":`, `{"system":[{"text":`, `{"messages":[{"content":`} {
		bodies["nested "+open] = fill("", open, "")
	}
	for name, parts := range map[string][3]string{
		"requests side by side": {`{"a":1`, `,"request":{"request":{}}`, `}`},
		"messages":              {`{"messages":[{}`, `,{"role":"system","content":""}`, `]}`},
		"messages with tools":   {`{"messages":[{"tools":[]}`, `,{"tools":[{}]}`, `]}`},
		"blocks":                {`{"system":[""`, `,"x-anthropic-billing-header: x"`, `]}`},
		"systems":               {`{"a":1`, `,"system":"x-anthropic-billing-header: x"`, `}`},
		"tools":                 {`{"tools":[{}`, `,{"name":""}`, `]}`},
		"declarations":          {`{"tools":[{"functionDeclarations":[{}`, `,{"name":""}`, `]}]}`},
		"numbers":               {`{"a":[1`, `,1`, `]}`},
		"spaces":                {`{`, ` `, `}`},
		"quotes":                {`{"system":"`, `\"`, `"}`},
		"backslashes":           {`{"system":"`, `\\`, `"}`},
		"names":                 {`{"a":1`, `,"b":1`, `}`},
		"open string":           {`{"system":"`, `x`, ``},
		"content first":         {`{"messages":[{"content":["a"`, `,""`, `],"role":"system"}]}`},
	} {
		bodies[name] = fill(parts[0], parts[1], parts[2])
	}
	for name, body := range bodies {
		start := time.Now()
		h := headers("User-Agent: acme/1")
		Identify(h).Refine(h, "key", "", []byte(body))
		// under 200 ms, and room for a busy machine and the race detector
		if took := time.Since(start); took > time.Second {
			t.Errorf("%s: %v", name, took)
		} else {
			t.Logf("%s: %v", name, took)
		}
	}
	many := http.Header{"User-Agent": {"acme/1"}}
	for i := range 20000 {
		many[fmt.Sprint("X-Acme-", i)] = []string{"1"}
	}
	few := testing.Benchmark(func(b *testing.B) {
		for b.Loop() {
			Identify(many)
		}
	})
	if took := few.NsPerOp(); took > 300_000 {
		t.Errorf("20000 headers: %d ns", took)
	}
	if app := Identify(many); strings.Contains(app.base, "X-Acme") {
		t.Error("they are in the fingerprint")
	}
}

func TestTheBodyIsReadInAnyOrder(t *testing.T) {
	for body, want := range map[string]string{
		`{"messages":[{"content":"one","role":"system"},{"role":"developer","content":[{"text":"two"}]},{"role":"user","content":"no"},{"role":"system","content":"no"}],"tools":[{"name":"a"}]}`: "one|two + a",
		`{"request":{"systemInstruction":{"parts":[{"text":"one"}]},"request":{"system":"no"}},"tools":[{"type":"function","function":{"parameters":{"name":"no"},"name":"b"}}]}`:                 "one + b",
		` { "x" : [ { "system" : "no" } , "}" , "\\\"" ] , "system" : [ "one" , { "type" : "text" , "text" : "two" } ] } `:                                                                        "one|two + ",
		`{"tools":{"name":"no"},"messages":{"role":"system"},"system":{"text":"no"},"instructions":"one"}`:                                                                                        "one + ",
		`{"system":"one"`: "one + ", ``: " + ", `null`: " + ",
	} {
		blocks, tools, whole := opening([]byte(body))
		if got := strings.Join(blocks, "|") + " + " + strings.Join(tools, "|"); got != want || !whole {
			t.Errorf("%s\n got %s, want %s", body, got, want)
		}
	}
	// what was not read to the end gets no fingerprint of its tools
	h := headers("User-Agent: acme/1")
	long := `{"tools":[{"name":"a"}],"x":"` + strings.Repeat("x", maxScan) + `"}`
	if got := Identify(h).Refine(h, "key", "", []byte(long)); got.ID != Identify(h).ID {
		t.Errorf("%v", got)
	}
}

func TestWhatIsRemovedFromASample(t *testing.T) {
	for _, private := range []string{
		"acme.com", "macbook.local", "db.internal:5432", "localhost:8080", "sk-abc123def456", "sk_live_abcd", "token=abcd1234efgh5678", "token: abcd", `"api_key": "ab cd"`, "ACME_SECRET=abcd",
		"ghp_abcdefABCDEF", "github_pat_11ABC", "xoxb-12-ab", "AKIAABCDEFGH", "eyJhbGciOi", "Bearer abcd", "Authorization: Bearer abcd", "abcd1234efgh", "+33 6 12 34 56 78", "(555) 010-0199", "06.12.34.56.78", "2026-01-02",
		"192.0.2.1", "fe80::1", "00:1b:44:11:3a:b7", "person@acme", "~/notes", "/etc/acme", `C:\Users\person`, "https://acme.test/x", "src/acme", "b\u00fccher.example", "5f0c1a2b-1c2d",
	} {
		got := redact("You are a helper " + private + " and more")
		if !strings.HasPrefix(got, "You are a helper ") || !strings.HasSuffix(got, " and more") || !strings.Contains(got, removed) {
			t.Errorf("%s: %s", private, got)
		}
		for _, part := range strings.FieldsFunc(private, func(r rune) bool { return strings.ContainsRune(" \"=:", r) }) {
			if len(part) > 3 && !slices.Contains([]string{"password", "token"}, part) && strings.Contains(got, part) {
				t.Errorf("%s: %s", private, got)
			}
		}
	}
	const kept = "You are Acme, an agent for 3 kinds of work. Be brief, use tools and answer in 2 lines: yes or no."
	if got := redact(kept); got != kept {
		t.Error(got)
	}
	// a key that is cut in half has no form that is known
	text := strings.Repeat("a word ", 56) + "Abcdefghijk"
	if got := start(`"` + text + `lmnop1234567890"`); strings.Contains(got, "Abc") || !strings.HasSuffix(got, "a word") {
		t.Error(got)
	}
}

func TestSamplesHaveNothingPrivate(t *testing.T) {
	var got []Sample
	OnUnknown(func(_ string, sample func() Sample) { got = append(got, sample()) })
	defer OnUnknown(nil)
	text := `You are Acme, helping person@acme.test in /Users/person/secret and ~/secret, C:\\Users\\person, src/secret/file.go at https://user:pass@acme.test/x?k=1 on mac.home.acme.test with key sk-abcdefghijklmnopqrstuvwxyz0123 and id 123456789. ` + strings.Repeat("word ", 200)
	h := headers("User-Agent: acme/1.0 (person)", "X-Acme: hidden", "Authorization: Bearer hidden")
	Identify(h).Refine(h, "key", "sample", []byte(anthropicBody(`"`+text+`"`, "do_it", "person@acme.test", "mcp__secret__x")))
	if len(got) != 1 {
		t.Fatalf("%d samples", len(got))
	}
	s := got[0]
	shown := fmt.Sprintf("%+v", s)
	for _, private := range []string{"person", "secret", "acme.test", "sk-", "123456789", "hidden", "Authorization"} {
		if strings.Contains(shown, private) {
			t.Errorf("%s is in %s", private, shown)
		}
	}
	if s.Product != "acme" || !slices.Equal(s.Tools, []string{"do_it"}) || !slices.Equal(s.Headers, []string{"X-Acme"}) || len(s.Opening) > sampleLen || !strings.HasPrefix(s.Opening, "You are Acme, helping [...]") {
		t.Errorf("%+v", s)
	}
}

func FuzzOpening(f *testing.F) {
	f.Add([]byte(anthropicBody(`"You are Cline \u00e9"`, "a")))
	f.Add([]byte(`{"system":"` + strings.Repeat(`\\`, 300) + `"}`))
	f.Add([]byte(strings.Repeat(`{"request":`, 50)))
	f.Add([]byte(`{"messages":[{"content":[{"text":"x"}],"role":"system"},{"tools":[{"function":{"name":"a"}}]}]}`))
	f.Add([]byte(`{"tools":[{"functionDeclarations":[{"name":"a"}]}],"systemInstruction":{"parts":[{"text":"x"}]}}`))
	f.Add([]byte(`{"a"],"system":}`))
	f.Add([]byte(`{"system":"` + strings.Repeat(`é`, 300) + `"}`))
	f.Fuzz(func(t *testing.T, body []byte) {
		blocks, _, _ := opening(body)
		for _, b := range blocks {
			if len(b) > 3*openingLen {
				t.Fatalf("%d bytes", len(b))
			}
		}
	})
}

func largeBody() []byte {
	text := strings.Repeat("some words of a long talk ", 40)
	var b strings.Builder
	b.WriteString(`{"model":"m","messages":[{"role":"system","content":"You are an assistant"}`)
	for b.Len() < 750<<10 {
		fmt.Fprintf(&b, `,{"role":"user","content":%q}`, text)
	}
	b.WriteString(`],"tools":[`)
	for i := range 50 {
		if i > 0 {
			b.WriteByte(',')
		}
		fmt.Fprintf(&b, `{"type":"function","function":{"name":"tool_%d","description":%q}}`, i, text)
	}
	return []byte(b.String() + `]}`)
}

func BenchmarkIdentify(b *testing.B) {
	for name, h := range map[string]http.Header{"first rules": headers("User-Agent: claude-cli/2.1.358 (external, cli)"), "unknown": headers("User-Agent: acme/1", "X-Acme: 1", "Accept: x")} {
		b.Run(name, func(b *testing.B) {
			b.ReportAllocs()
			for b.Loop() {
				Identify(h)
			}
		})
	}
}

func BenchmarkPromptOf800KB(b *testing.B) {
	body, h := largeBody(), headers("User-Agent: OpenAI/JS 1.0")
	app := Identify(h)
	b.Run("first", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			app.look(body)
		}
	})
	b.Run("without a session", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			app.Refine(h, "key", "", body)
		}
	})
	b.Run("known", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			app.Refine(h, "key", "bench", body)
		}
	})
}
