import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { complete } = require("../src/providers/provider-service.js");

const originalFetch = globalThis.fetch;
const requests = [];

try {
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).endsWith("/api/v1/models")) return new Response(JSON.stringify({ data: [
      { id: "provider/model", architecture: { input_modalities: ["text", "image"] }, supported_parameters: ["tools"] },
    ] }), { status: 200 });
    const body = JSON.parse(options.body);
    requests.push({ url, body });
    if (String(url).includes("anthropic")) {
      return new Response(JSON.stringify({
        content: [{ type: "tool_use", id: "claude_call", name: "computer_action", input: { type: "open_url", url: "https://www.youtube.com" } }],
      }), { status: 200 });
    }
    if (String(url).includes("127.0.0.1")) {
      return new Response(JSON.stringify({
        message: { tool_calls: [{ id: "ollama_call", function: { name: "computer_action", arguments: { type: "launch_application", application: "notepad" } } }] },
      }), { status: 200 });
    }
    return new Response(JSON.stringify({
      choices: [{
        message: {
          content: null,
          tool_calls: [{ id: "router_call", type: "function", function: { name: "computer_action", arguments: JSON.stringify({ type: "mouse_double_click", x: 10, y: 20 }) } }],
        },
      }],
    }), { status: 200 });
  };

  const claude = await complete("anthropic", { model: "claude-sonnet-4-5" }, "anthropic-key", "Open YouTube", {
    computerUse: true, returnStructured: true,
  });
  assert.equal(claude.toolCalls[0].name, "computer_action");
  assert.equal(claude.toolCalls[0].arguments.type, "open_url");
  assert.ok(requests[0].body.tools?.[0].input_schema);
  assert.doesNotMatch(JSON.stringify(claude), /MARJIN_ACTION/);

  const router = await complete("openrouter", { model: "provider/model" }, "router-key", "Double click", {
    computerUse: true, returnStructured: true,
  });
  assert.equal(router.toolCalls[0].arguments.type, "mouse_double_click");
  assert.equal(requests[1].body.tools?.[0].function?.name, "computer_action");

  const ollama = await complete("ollama", { baseUrl: "http://127.0.0.1:11434", model: "llama3.2" }, "", "Open Notepad", {
    computerUse: true, returnStructured: true,
  });
  assert.equal(ollama.toolCalls[0].arguments.application, "notepad");
  assert.equal(requests[2].body.tools?.[0].function?.name, "computer_action");

  await assert.rejects(
    () => complete("codex", { model: "gpt-5-codex" }, "", "Open Notepad", { computerUse: true }),
    /no Marjin tool bridge/,
  );

  console.log("Claude, OpenRouter, Ollama native tool-call adapter fixtures passed; Codex bridge rejection passed.");
} finally {
  globalThis.fetch = originalFetch;
}
