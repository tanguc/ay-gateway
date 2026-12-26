import type { Setup } from "./data";

// What to do with a new key, for each app the form of a new key offers. Claude
// Code, Codex and OpenCode are set up in a file of their own, Cursor in its
// settings, and anything else in its code

type Known = "Claude Code" | "Codex" | "OpenCode" | "Cursor";
const known: Known[] = ["Claude Code", "Codex", "OpenCode", "Cursor"];

/** The app of a key can come with more behind it, like "Claude Code, Alex" */
export function appKind(app: string): Known | null {
  const text = app.trim().toLowerCase();
  return known.find((one) => text === one.toLowerCase() || (text.startsWith(one.toLowerCase()) && /^[\s,]/.test(text.slice(one.length)))) ?? null;
}

const last = ["Never print the key, and never put it in git.", "If the gateway refuses a request, show me its message. It says why."];
const trust = "The key is part of this text, so paste it only into a tool you trust.";
/** what stands where the key goes, for someone who puts it in themselves */
const place = "PUT-THE-KEY-HERE";

type Text = { about: string; addresses: string[]; noKey: string; steps: string[] };

function textFor(app: string, at: Setup["addresses"], secret?: string): Text {
  const models = `Get the list of models from ${at.openai}/models, with the key as a Bearer token.`;
  const mine = `Write ${place} where the key goes, and tell me when I should replace it. Don't ask me to paste it into this chat.`;
  const inShell = "Key: it is in the environment variable AY_KEY. If it is missing, ask me to set it. Don't ask me to paste it into this chat.";
  const save = secret ? "Set the environment variable AY_KEY to the key in the profile of my shell. If that file is in a git repository, ask me for another place first." : "Check that AY_KEY is set, without printing it.";
  switch (appKind(app)) {
    case "Claude Code":
      return {
        about: "Connect Claude Code on this machine to our AI gateway. This is about Claude Code itself, not about the code of a project.",
        addresses: [`Address: ${at.claude} (without /v1, Claude Code adds that)`],
        noKey: `Key: it is not in this text. ${mine}`,
        steps: [
          "Open ~/.claude/settings.json, on Windows %USERPROFILE%\\.claude\\settings.json. Make it if it is missing, and keep what is in it. It is in my home folder, outside of every project. If it is in a git repository all the same, ask me first.",
          `Set these two in its "env" block: ANTHROPIC_BASE_URL to ${at.claude} and ANTHROPIC_AUTH_TOKEN to ${secret ? "the key" : place}. Never put them into the .claude/settings.json of a project, that file goes to git.`,
          "If ANTHROPIC_API_KEY or another ANTHROPIC_BASE_URL is set there or in my shell, tell me. They get in the way.",
          `${secret ? "" : "Wait until I have put the key in. "}${models} If the model Claude Code starts with is not in it, show me the list, ask which one I want, and set that name as "model" in the same file.`,
          'Test it with: claude -p "Answer with ok". Show me the answer.',
          "Tell me what you changed, and that I have to start Claude Code again. /status then shows the address of the gateway.",
        ],
      };
    case "Codex":
      return {
        about: "Connect Codex on this machine to our AI gateway. This is about Codex itself, not about the code of a project.",
        addresses: [`Address: ${at.openai}`],
        noKey: inShell,
        steps: [
          save,
          "Open ~/.codex/config.toml. Make it if it is missing, and keep what is in it. The config.toml of a project can't set a provider.",
          `Add the provider: [model_providers.ay] with name = "ay", base_url = "${at.openai}", env_key = "AY_KEY" and wire_api = "responses". The key itself does not go into this file.`,
          `${models} Show it to me and ask which one I want.`,
          'At the top of the file, above every [table], set model_provider = "ay" and model to that name.',
          'Test it in a new shell with: codex exec --skip-git-repo-check "Answer with ok". Show me the answer.',
          "Tell me which files you changed.",
        ],
      };
    case "OpenCode":
      return {
        about: "Connect OpenCode on this machine to our AI gateway. This is about OpenCode itself, not about the code of a project.",
        addresses: [`Address: ${at.openai}`],
        noKey: inShell,
        steps: [
          save,
          "Read https://opencode.ai/docs/providers/ on how the installed version of OpenCode adds a provider of its own that speaks the OpenAI format. The names of the fields differ between versions.",
          `${models} Show it to me and ask which ones I want.`,
          `Add the provider "ay" to ~/.config/opencode/opencode.json, or to opencode.jsonc if that is there. Keep what is in it. Its baseURL is ${at.openai}, its apiKey is {env:AY_KEY}, and its models are the ones I picked. The key itself does not go into this file.`,
          'Test it in a new shell with: opencode run --model ay/<model> "Answer with ok". Show me the answer.',
          "Tell me which files you changed.",
        ],
      };
    case "Cursor":
      return {
        about: "Help me connect Cursor to our AI gateway. It is set in the settings of Cursor, not in a file, so tell me what to click, one step at a time.",
        addresses: [`Address: ${at.openai}`],
        noKey: "Key: it is not in this text. I type it into Cursor myself. Don't ask me to paste it into this chat.",
        steps: [
          `Cursor sends requests through its own servers, so they have to reach ${at.openai} from the internet. If it is an address of my own network or of this machine, tell me that Cursor can't use it, and stop.`,
          "I open the settings of Cursor and there Models, then the part for API keys.",
          `I put the key into "OpenAI API Key", switch on "Override OpenAI Base URL" and type ${at.openai} there.`,
          `I need the names of the models. They are at ${at.openai}/models, which takes the key as a Bearer token. Give me a command that shows them and reads the key without printing it.`,
          "I add one of these names as a model, pick it in the chat, and send a short message. Ask me what came back.",
        ],
      };
  }
  return {
    about: `Connect ${app} to our AI gateway.`,
    addresses: [`Address for the Claude format: ${at.claude}`, `Address for the OpenAI format: ${at.openai}`, `Address for the Gemini format: ${at.gemini}`],
    noKey: inShell,
    steps: [
      "Find where this project calls an AI service.",
      `Use the address above that fits, and read the key from AY_KEY.${secret ? " Save the key in a file that git ignores." : ""}`,
      `Get the list of models from ${at.openai}/models. Use only names from that list.`,
      "Send one short test request and show me the answer.",
      "Tell me which files you changed.",
    ],
  };
}

/** What goes to a coding agent. Without `secret` it says where the key is */
export function setupPrompt(app: string, { addresses }: Setup, secret?: string) {
  const { about, addresses: lines, noKey, steps } = textFor(app, addresses, secret);
  return [about, "", ...lines, ...(secret ? [`Key: ${secret}`, trust] : [noKey]), "", "Do this:", ...steps.map((one, i) => `${i + 1}. ${one}`), "", ...last].join("\n");
}

/** Where the prompt belongs */
export function pasteText(app: string) {
  const kind = appKind(app);
  if (!kind) return "Paste this into the agent that works on your app. It does the rest.";
  if (kind === "Cursor") return "Cursor is set up in its settings. Paste this into an agent that walks you through, or take Myself.";
  return `Paste this into a coding agent on the machine where ${kind} runs. ${kind} itself can do it too, as long as it still works without the gateway.`;
}

export function byHand(app: string, { addresses: at }: Setup, secret: string): { text: string; lines: string } {
  switch (appKind(app)) {
    case "Claude Code":
      return {
        text: 'Put these two lines in the terminal where you start Claude Code. To keep them, put both names and values into "env" in ~/.claude/settings.json.',
        lines: `export ANTHROPIC_BASE_URL=${at.claude}\nexport ANTHROPIC_AUTH_TOKEN=${secret}`,
      };
    case "Codex":
      return {
        text: "The first line goes into the profile of your shell. In ~/.codex/config.toml, model_provider and model go to the top and the block below them to the end. Models has the names.",
        lines: `export AY_KEY=${secret}\n\nmodel_provider = "ay"\nmodel = "a name from the list"\n\n[model_providers.ay]\nname = "ay"\nbase_url = "${at.openai}"\nenv_key = "AY_KEY"\nwire_api = "responses"`,
      };
    case "OpenCode":
      return { text: "Run /connect in OpenCode or add a provider of the OpenAI format to ~/.config/opencode/opencode.json, with these two.", lines: `Address ${at.openai}\nKey ${secret}` };
    case "Cursor":
      return { text: "In the settings of Cursor, under Models: put the key into OpenAI API Key, and the address into Override OpenAI Base URL. Cursor sends requests through its own servers, so the address must be open to the internet.", lines: `Address ${at.openai}\nKey ${secret}` };
  }
  return { text: "Most apps ask for these two. Apps in the Claude format use the address without /v1.", lines: `Address ${at.openai}\nKey ${secret}` };
}

/** For an agent that keeps its own model and asks others with ask_model. Null when the gateway has that turned off */
export function asTool(app: string, { addresses: { mcp } }: Setup, secret: string): { text: string; lines: string } | null {
  if (!mcp) return null;
  const about = "The agent keeps the model it has, and gets the tools list_models and ask_model for all models of this key.";
  const headers = `"headers": { "Authorization": "Bearer ${secret}" }`;
  switch (appKind(app)) {
    case "Claude Code":
      return { text: `${about} Run this in a terminal, then start Claude Code again.`, lines: `claude mcp add --transport http --scope user ay-models ${mcp} \\\n  --header "Authorization: Bearer ${secret}"` };
    case "Codex":
      return {
        text: `${about} The first line goes into the profile of your shell, the block to the end of ~/.codex/config.toml.`,
        lines: `export AY_KEY=${secret}\n\n[mcp_servers.ay-models]\nurl = "${mcp}"\nbearer_token_env_var = "AY_KEY"\ntool_timeout_sec = 900`,
      };
    case "OpenCode":
      return { text: `${about} Add this to ~/.config/opencode/opencode.json, and keep what is in it.`, lines: `"mcp": {\n  "ay-models": {\n    "type": "remote",\n    "url": "${mcp}",\n    ${headers}\n  }\n}` };
    case "Cursor":
      return { text: `${about} Add this to ~/.cursor/mcp.json, and keep what is in it.`, lines: `{\n  "mcpServers": {\n    "ay-models": {\n      "url": "${mcp}",\n      ${headers}\n    }\n  }\n}` };
  }
  return { text: "Any agent that takes MCP servers over HTTP can ask the models of this key with the tools list_models and ask_model. It needs these two.", lines: `Address ${mcp}\nHeader Authorization: Bearer ${secret}` };
}
