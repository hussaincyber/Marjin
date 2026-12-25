import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { stripSensitiveSettings } = require("../src/security/settings-sanitizer.js");

const input = {
  theme: "dark",
  providers: {
    openrouter: { model: "vendor/model", apiKey: "secret", client_secret: "client-secret" },
  },
  voice: { engine: "elevenlabs", api_key: "voice-secret" },
  googleAccount: { email: "user@example.test", access_token: "token", refreshToken: "refresh", token: "generic-token" },
  nested: [{ name: "safe", credentials: { password: "no" }, oauthTokens: ["token"] }],
};
const output = stripSensitiveSettings(input);
assert.equal(output.providers.openrouter.model, "vendor/model");
assert.ok(!JSON.stringify(output).includes("secret"));
assert.ok(!JSON.stringify(output).includes("token"));
assert.equal(output.googleAccount.email, "user@example.test");
assert.equal(output.nested[0].name, "safe");
console.log("Settings sanitizer fixtures passed: credential fields removed recursively.");
