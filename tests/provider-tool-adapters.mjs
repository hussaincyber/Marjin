import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { complete } = require("../src/providers/provider-service.js");

const originalFetch = globalThis.fetch;
const originalPath = process.env.PATH;
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "marjin-codex-fixture-"));
const isWin = process.platform === "win32";
const codexPath = path.join(temp, isWin ? "codex.cmd" : "codex");
const codexReply = JSON.stringify({ text: "Codex bridge ready", toolCalls: [{ id: "codex-action-1", name: "computer_action", arguments: { type: "open_url", url: "https://example.com" } }] });
const script = isWin
  ? `@echo off\r\nif "%1"=="--version" echo codex-fixture 1.0\r\nif "%1"=="login" echo Logged in\r\nif "%1"=="--ask-for-approval" if "%2"=="never" if "%3"=="exec" echo ${codexReply}\r\n`
  : `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "codex-fixture 1.0"; elif [ "$1" = "login" ]; then echo "Logged in"; elif [ "$1" = "--ask-for-approval" ] && [ "$2" = "never" ] && [ "$3" = "exec" ]; then shift 3; while [ "$1" != "-" ]; do if [ "$1" = "--image" ]; then shift; test -s "$1" || exit 3; fi; shift; done; cat >/dev/null; printf '%s\n' '${codexReply}'; fi\n`;
fs.writeFileSync(codexPath, script, { mode: 0o755 });
process.env.PATH = `${temp}${path.delimiter}${originalPath}`;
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

  const codex = await complete("codex", { model: "default" }, "", "Open example.com", {
    computerUse: true, returnStructured: true,
    systemInstruction: "Marjin system instruction",
  });
  assert.equal(codex.text, "Codex bridge ready");
  assert.equal(codex.toolCalls[0].name, "computer_action");
  assert.equal(codex.toolCalls[0].arguments.type, "open_url");
  const codexWithScreenshot = await complete("codex", { model: "default" }, "", "Inspect the screen", {
    computerUse: true, returnStructured: true, liveModeEnabled: true,
    image: { data: Buffer.from("fixture-image").toString("base64"), mimeType: "image/png" },
  });
  assert.equal(codexWithScreenshot.text, "Codex bridge ready", "Codex receives screenshots through its documented --image argument");

  console.log("Claude, OpenRouter, Ollama, and Codex computer-action bridge fixtures passed.");
} finally {
  globalThis.fetch = originalFetch;
  process.env.PATH = originalPath;
  fs.rmSync(temp, { recursive: true, force: true });
}
