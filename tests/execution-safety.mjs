import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { runAgentTask } = require("../src/agent/agent-runtime.js");
const { ActiveAgentManager } = require("../src/agents/active-agent-manager.js");
const { validateAction } = require("../src/control/action-policy.js");

assert.throws(() => validateAction({ type: "launch_application", application: "cmd" }), /not allowed/);
assert.throws(() => validateAction({ type: "open_url", url: "file:///C:/secret.txt" }), /HTTP\(S\)/);

const controller = new AbortController();
let executions = 0;
await assert.rejects(
  () => runAgentTask({
    message: "Run two actions",
    provider: "gemini",
    computerUse: true,
    signal: controller.signal,
    complete: async (_prompt, context) => context.history.length
      ? { text: "Should not be reached" }
      : {
        toolCalls: [
          { id: "first", name: "computer_action", arguments: { type: "mouse_move", x: 1, y: 1 } },
          { id: "second", name: "computer_action", arguments: { type: "mouse_move", x: 2, y: 2 } },
        ],
      },
    executeAction: async () => {
      executions += 1;
      controller.abort();
      return { ok: true };
    },
    confirmAction: async () => true,
  }),
  /cancelled/,
);
assert.equal(executions, 1, "Cancellation must block queued tool calls");

const manager = new ActiveAgentManager({
  providerDefinitions: { gemini: {}, anthropic: {} },
  getSettings: () => ({ provider: "gemini", providers: { gemini: { model: "fixture" } } }),
  saveSettings: () => {},
});
manager.initialize();
const session = manager.beginTask("gemini");
manager.switch("anthropic");
assert.throws(() => manager.assertSession(session.id), /no longer authorized/);

console.log("Invalid action, cancellation, queued-action blocking, and stale-session safety tests passed.");
