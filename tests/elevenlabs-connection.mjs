import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { testConnection } = require("../src/providers/provider-service.js");

let seen;
globalThis.fetch = async (url, options = {}) => {
  seen = { url: String(url), headers: options.headers || {} };
  return new Response(JSON.stringify([{ model_id: "eleven_multilingual_v2" }]), { status: 200 });
};
const result = await testConnection("elevenlabs", {}, "fixture-elevenlabs-key");
assert.equal(result.ok, true);
assert.equal(result.provider, "elevenlabs");
assert.equal(seen.url, "https://api.elevenlabs.io/v1/models");
assert.equal(seen.headers["xi-api-key"], "fixture-elevenlabs-key");

globalThis.fetch = async () => new Response(JSON.stringify({ detail: { status: "invalid_api_key", message: "Invalid API key" } }), { status: 401 });
await assert.rejects(() => testConnection("elevenlabs", {}, "bad-key"), /Invalid API key|authentication failed/i);
console.log("ElevenLabs credential test passed: authenticated models endpoint and rejected invalid key.");
