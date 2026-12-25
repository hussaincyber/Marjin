import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { validateAction, requiresConfirmation } = require("../src/control/action-policy.js");
const { extractAction } = require("../src/agent/agent-runtime.js");
const { LiveModeService } = require("../src/control/live-mode-service.js");

assert.equal(validateAction({ type: "mouse_move", x: 10, y: 20 }).x, 10);
assert.equal(requiresConfirmation({ type: "keyboard_type", text: "hello" }), true);
assert.throws(() => validateAction({ type: "launch_application", application: "powershell" }), /not allowed/);
assert.equal(extractAction('MARJIN_ACTION: {"type":"mouse_click","button":"left","clicks":1}'), null);
assert.equal(validateAction({ type: "mouse_double_click", x: 10, y: 20 }).type, "mouse_double_click");
assert.equal(validateAction({ type: "get_active_window" }).type, "get_active_window");
assert.equal(validateAction({ type: "list_windows" }).type, "list_windows");
assert.equal(validateAction({ type: "take_screenshot", reason: "inspect screen" }).type, "take_screenshot");
assert.equal(validateAction({ type: "open_url", url: "https://www.youtube.com" }).url, "https://www.youtube.com/");
assert.throws(() => validateAction({ type: "open_url", url: "javascript:alert(1)" }), /HTTP\(S\)/);
assert.throws(() => validateAction({ type: "open_url", url: "https://user:password@example.com" }), /credentials/);
const live = new LiveModeService({ isEnabled: () => false });
await assert.rejects(() => live.capture("user_requested", true), /Live Mode is off/);
console.log("Computer control and Live Mode smoke checks passed.");
