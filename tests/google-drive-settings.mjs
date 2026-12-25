import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const {
  sanitizeSyncableSettings,
  selectSyncableSettings,
  applySyncedSettings,
  GoogleDriveSettingsStore,
} = require("../src/sync/google-drive-settings.js");

const unsafe = {
  theme: "light",
  accent: "#123456",
  provider: "openrouter",
  providers: {
    openrouter: { model: "openai/gpt-4o", apiKey: "must-not-sync", baseUrl: "http://local" },
    ollama: { model: "llama3.2", apiKey: "also-not-sync" },
  },
  voice: { engine: "kokoro", voice: "bm_george", speed: 1.1, volume: 0, elevenLabsApiKey: "do-not-sync" },
  computerControl: { enabled: true, showConfirmations: false },
  liveMode: true,
  googleAccount: { email: "private@example.test" },
};
const sanitized = sanitizeSyncableSettings(unsafe);
assert.deepEqual(selectSyncableSettings(unsafe), sanitized);
assert.equal(sanitized.theme, "light");
assert.equal(sanitized.providers.openrouter.model, "openai/gpt-4o");
assert.equal(sanitized.providers.ollama.model, "llama3.2");
assert.equal(sanitized.voice.volume, 0);
assert.ok(!JSON.stringify(sanitized).includes("must-not-sync"));
assert.ok(!("computerControl" in sanitized));
assert.ok(!("liveMode" in sanitized));
assert.ok(!("googleAccount" in sanitized));

const local = {
  theme: "dark",
  providers: { openrouter: { model: "old", baseUrl: "local-only" } },
  computerControl: { enabled: true, showConfirmations: true },
};
const merged = applySyncedSettings(local, sanitized);
assert.equal(merged.providers.openrouter.model, "openai/gpt-4o");
assert.equal(merged.providers.openrouter.baseUrl, "local-only");
assert.deepEqual(merged.computerControl, local.computerControl);

const calls = [];
const mockFetch = async (url, options = {}) => {
  calls.push({ url: String(url), options });
  if (String(url).includes("uploadType=multipart")) {
    return new Response(JSON.stringify({ id: "file-123", name: "marjin-settings.json" }), { status: 200 });
  }
  if (String(url).includes("spaces=appDataFolder")) {
    return new Response(JSON.stringify({ files: [{ id: "file-123", name: "marjin-settings.json" }] }), { status: 200 });
  }
  if (String(url).includes("alt=media")) {
    return new Response(JSON.stringify({ schemaVersion: 1, updatedAt: 123, settings: sanitized }), { status: 200 });
  }
  if (String(url).includes("uploadType=media")) {
    return new Response(JSON.stringify({ id: "file-123" }), { status: 200 });
  }
  throw new Error(`Unexpected fixture URL: ${url}`);
};

const store = new GoogleDriveSettingsStore(mockFetch);
const read = await store.read("fixture-token");
assert.equal(read.fileId, "file-123");
assert.equal(read.document.updatedAt, 123);
await store.write("fixture-token", { schemaVersion: 1, updatedAt: 456, settings: sanitized });
await store.write("fixture-token", { schemaVersion: 1, updatedAt: 789, settings: sanitized }, "file-123");
assert.equal(calls.filter((call) => call.options.method === "POST").length, 1);
assert.equal(calls.filter((call) => call.options.method === "PATCH").length, 1);
assert.ok(calls.every((call) => call.options.headers.Authorization === "Bearer fixture-token"));

const unauthorizedStore = new GoogleDriveSettingsStore(async () =>
  new Response(JSON.stringify({ error: { code: 401, message: "Invalid Credentials" } }), { status: 401 }));
await assert.rejects(
  () => unauthorizedStore.findFile("expired-token"),
  (error) => error.status === 401 && error.code === 401,
);

console.log("Google Drive settings fixtures passed: private-field exclusion, safe merge, read, create, and update.");
