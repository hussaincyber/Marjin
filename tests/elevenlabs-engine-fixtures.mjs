import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { ElevenLabsEngine } = require("../src/voice/elevenlabs-engine.js");

const originalFetch = globalThis.fetch;
let lastRequest;
try {
  globalThis.fetch = async (url, options = {}) => {
    lastRequest = { url: String(url), options };
    return new Response(Buffer.from([1, 2, 3, 4]), { status: 200, headers: { "Content-Type": "audio/mpeg" } });
  };
  const engine = new ElevenLabsEngine({
    apiKey: "fixture-key",
    voiceId: "fixture-voice",
    modelId: "eleven_multilingual_v2",
    speed: 0.95,
  });
  const audio = await engine.synthesize("Hello from Marjin");
  assert.deepEqual([...audio], [1, 2, 3, 4]);
  assert.equal(lastRequest.options.method, "POST");
  assert.equal(new URL(lastRequest.url).searchParams.get("output_format"), "mp3_44100_128");
  assert.equal(lastRequest.options.headers["xi-api-key"], "fixture-key");
  const body = JSON.parse(lastRequest.options.body);
  assert.equal(body.text, "Hello from Marjin");
  assert.equal(body.model_id, "eleven_multilingual_v2");
  assert.ok(!("output_format" in body), "output_format belongs in the query string");

  await engine.synthesize("Selected voice", { voiceId: "selected-voice-id" });
  assert.match(lastRequest.url, /selected-voice-id/);

  globalThis.fetch = async (_url, options = {}) => new Promise((resolve, reject) => {
    options.signal.addEventListener("abort", () => {
      const error = new Error("aborted");
      error.name = "AbortError";
      reject(error);
    }, { once: true });
  });
  const pending = engine.synthesize("cancel me");
  await new Promise((resolve) => setTimeout(resolve, 0));
  engine.stop();
  await assert.rejects(pending, (error) => error.name === "AbortError");
  assert.equal(engine.controller, null);

  console.log("ElevenLabs fixtures passed: endpoint parameters, request body, binary audio, and cancellation.");
} finally {
  globalThis.fetch = originalFetch;
}
