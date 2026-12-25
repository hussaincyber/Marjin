import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const provider = require("../src/providers/provider-service.js");
const { GEMINI_INTERACTIONS_ENDPOINT, GEMINI_PREFERRED_MODEL } = require("../src/providers/gemini-config.js");
const { ActiveAgentManager } = require("../src/agents/active-agent-manager.js");
const { runAgentTask } = require("../src/agent/agent-runtime.js");

const originalFetch = globalThis.fetch;
const calls = [];
const availableModels = [{ id: GEMINI_PREFERRED_MODEL, name: GEMINI_PREFERRED_MODEL }];

try {
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options, body: options.body ? JSON.parse(options.body) : null });
    return new Response(JSON.stringify({
      id: "int_test",
      steps: [{ type: "model_output", content: [{ type: "text", text: "fixture response" }] }],
      output_text: "fixture response",
    }), { status: 200, headers: { "content-type": "application/json" } });
  };

  const text = await provider.complete("gemini", {}, "fixture-key", "Hello", {
    availableModels, returnStructured: true, systemInstruction: "Marjin fixture",
  });
  assert.equal(text.text, "fixture response");
  assert.equal(calls[0].url, GEMINI_INTERACTIONS_ENDPOINT);
  assert.equal(calls[0].options.headers["x-goog-api-key"], "fixture-key");
  assert.equal(calls[0].body.model, GEMINI_PREFERRED_MODEL);
  assert.equal(calls[0].body.store, false);
  assert.equal(calls[0].body.system_instruction, "Marjin fixture");
  assert.equal(calls[0].body.input, "Hello");
  assert.ok(!JSON.stringify(calls).includes("deprecated-gemini-model"));
  await assert.rejects(() => provider.complete("gemini", {}, "", "No key", { availableModels }), /API key is not configured/);
  await assert.rejects(() => provider.complete("gemini", {}, "fixture-key", "No model", { availableModels: [{ id: "unknown-model" }] }), /No verified Gemini model/);

  calls.length = 0;
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options, body: JSON.parse(options.body) });
    return new Response(JSON.stringify({
      steps: [{ type: "function_call", id: "fc_1", name: "computer_action", arguments: { type: "mouse_click", button: "left", clicks: 1 } }],
    }), { status: 200 });
  };
  const toolResponse = await provider.complete("gemini", {}, "fixture-key", "Click", {
    availableModels, computerUse: true, returnStructured: true,
  });
  assert.equal(toolResponse.toolCalls[0].name, "computer_action");
  assert.equal(toolResponse.toolCalls[0].arguments.type, "mouse_click");
  assert.equal(calls[0].body.tools[0].type, "function");

  await assert.rejects(
    () => provider.complete("gemini", {}, "fixture-key", "Describe this", {
      availableModels, image: { data: "AAAA", mimeType: "image/png" }, liveModeEnabled: false,
    }),
    /Live Mode is off/,
  );

  calls.length = 0;
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options, body: JSON.parse(options.body) });
    return new Response(JSON.stringify({
      id: "int_image",
      steps: [{ type: "model_output", content: [{ type: "text", text: "fixture response" }] }],
      output_text: "fixture response",
    }), { status: 200 });
  };
  const imageResponse = await provider.complete("gemini", {}, "fixture-key", "Describe this", {
    availableModels, image: { data: "AAAA", mimeType: "image/png" }, liveModeEnabled: true, returnStructured: true,
  });
  assert.equal(imageResponse.text, "fixture response");
  assert.equal(calls[0].body.input[0].type, "image");
  assert.equal(calls[0].body.input[0].mime_type, "image/png");

  let attempts = 0;
  globalThis.fetch = async (url, options = {}) => {
    attempts += 1;
    if (attempts === 1) return new Response(JSON.stringify({ error: { message: "model is no longer available" } }), { status: 404 });
    return new Response(JSON.stringify({ output_text: "fallback response", steps: [] }), { status: 200 });
  };
  const fallback = await provider.complete("gemini", {}, "fixture-key", "Fallback", {
    availableModels: [{ id: GEMINI_PREFERRED_MODEL }, { id: "gemini-3.1-flash-lite" }], returnStructured: true,
  });
  assert.equal(fallback.text, "fallback response");
  assert.equal(attempts, 2);

  let executed = 0;
  const agent = await runAgentTask({
    message: "Click once",
    provider: "gemini",
    computerUse: true,
    complete: async (_prompt, context) => {
      if (!context.history?.length) return { toolCalls: [{ name: "computer_action", arguments: { type: "mouse_click", button: "left", clicks: 1 } }] };
      return { text: "Action complete" };
    },
    executeAction: async () => { executed += 1; return { ok: true }; },
    confirmAction: async () => true,
  });
  assert.equal(executed, 1);
  assert.equal(agent.text, "Action complete");

  let release;
  const manager = new ActiveAgentManager({
    providerDefinitions: { gemini: {}, anthropic: {} },
    getSettings: () => ({ provider: "gemini", providers: { gemini: { model: GEMINI_PREFERRED_MODEL } } }),
    saveSettings: () => {},
  });
  manager.initialize();
  const session = manager.beginTask("gemini");
  assert.throws(() => manager.beginTask("gemini"), /already running/);
  manager.switch("anthropic");
  assert.equal(session.signal.aborted, true);
  assert.equal(manager.snapshot().provider, "anthropic");
  release = true;
  assert.equal(release, true);

  console.log("Gemini Interactions, Live Mode, tool-call, fallback, and active-agent fixture tests passed.");
} finally {
  globalThis.fetch = originalFetch;
}
