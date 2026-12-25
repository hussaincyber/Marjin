import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { testConnection, complete } = require("../src/providers/provider-service.js");
const originalFetch = globalThis.fetch;
const calls = [];
try {
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith("/api/v1/key")) {
      return new Response(JSON.stringify({ data: { label: "Marjin fixture key" } }), { status: 200 });
    }
    if (String(url).endsWith("/api/v1/models")) {
      return new Response(JSON.stringify({ data: [
        { id: "openai/gpt-4o", name: "GPT-4o", context_length: 128000, architecture: { input_modalities: ["text", "image"] }, supported_parameters: ["tools"] },
        { id: "anthropic/claude-sonnet", name: "Claude Sonnet", architecture: { input_modalities: ["text"] }, supported_parameters: ["tools"] },
        { id: "", name: "broken entry" },
      ] }), { status: 200 });
    }
    throw new Error(`Unexpected URL ${url}`);
  };
  const result = await testConnection("openrouter", {}, "sk-or-fixture");
  assert.equal(result.ok, true);
  assert.equal(result.models.length, 2);
  assert.equal(result.models[0].capabilities.computerUse, false);
  assert.equal(result.models[1].capabilities.computerUse, true);
  assert.ok(calls[0].url.endsWith("/api/v1/key"), "Connection test verifies the actual key, not just the public catalogue");
  assert.ok(calls[1].url.endsWith("/api/v1/models"));

  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: "Invalid API key" } }), { status: 401 });
  await assert.rejects(() => testConnection("openrouter", {}, "invalid"), /OpenRouter authentication failed: Invalid API key/);
  // OpenRouter can return an HTTP 200 response containing a top-level error envelope.
  globalThis.fetch = async () => new Response(JSON.stringify({
    id: "gen-fixture-200",
    error: { message: "No eligible provider", code: 503, metadata: { error_type: "provider_unavailable", provider_code: "NO_PROVIDER" } },
  }), { status: 200 });
  await assert.rejects(
    () => complete("openrouter", { model: "openai/gpt-4o" }, "sk-or-fixture", "Hello"),
    (error) => error.message.includes("No eligible provider") && error.generationId === "gen-fixture-200" && error.errorType === "provider_unavailable" && error.providerCode === "NO_PROVIDER",
  );

  // HTTP failures preserve typed diagnostics and the generation ID as well.
  globalThis.fetch = async () => new Response(JSON.stringify({
    id: "gen-fixture-402",
    error: { code: 402, message: "Insufficient credits", metadata: { error_type: "insufficient_funds", provider_code: "PAYMENT_REQUIRED" } },
  }), { status: 402 });
  await assert.rejects(
    () => complete("openrouter", { model: "openai/gpt-4o" }, "sk-or-fixture", "Hello"),
    /Insufficient credits.*type=insufficient_funds.*provider_code=PAYMENT_REQUIRED.*generation=gen-fixture-402/,
  );

  // A provider error can also be embedded in an individual choice.
  globalThis.fetch = async () => new Response(JSON.stringify({
    id: "gen-fixture-choice",
    choices: [{ message: { role: "assistant", content: "" }, finish_reason: "error", error: { code: 502, message: "Upstream disconnected", metadata: { error_type: "provider_unavailable" } } }],
  }), { status: 200 });
  await assert.rejects(() => complete("openrouter", { model: "openai/gpt-4o" }, "sk-or-fixture", "Hello"), /Upstream disconnected/);

  // Never send Marjin's custom tools to a model that doesn't advertise tool support.
  let generationSent = false;
  globalThis.fetch = async (url) => {
    if (String(url).endsWith("/api/v1/models")) return new Response(JSON.stringify({ data: [
      { id: "text-only/model", architecture: { input_modalities: ["text"] }, supported_parameters: [] },
    ] }), { status: 200 });
    generationSent = true;
    return new Response(JSON.stringify({ choices: [{ message: { content: "unexpected" } }] }), { status: 200 });
  };
  await assert.rejects(() => complete("openrouter", { model: "text-only/model" }, "sk-or-fixture", "Click this", { computerUse: true }), /does not advertise tool support/);
  assert.equal(generationSent, false, "unsupported tool requests are rejected before inference");

  console.log("OpenRouter fixtures passed: authentication, catalogue capabilities, HTTP-200 error envelopes, choice errors, and tool-capability enforcement.");
} finally {
  globalThis.fetch = originalFetch;
}
