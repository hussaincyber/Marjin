const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { app } = require("electron");
const { listGeminiModels, complete } = require("../src/providers/provider-service");
const { runAgentTask } = require("../src/agent/agent-runtime");
const { LiveModeService } = require("../src/control/live-mode-service");

app.whenReady().then(async () => {
  const match = fs.readFileSync(path.join(__dirname, "..", "Jarvis Key.env"), "utf8").match(/^\s*GEMINI_API_KEY\s*=\s*(.*)\s*$/m);
  const key = match && match[1].replace(/^['"]|['"]$/g, "");
  if (!key) throw new Error("GEMINI_API_KEY missing");
  const live = new LiveModeService({ userDataPath: app.getPath("temp"), isEnabled: () => true });
  const models = await listGeminiModels(key);
  let captures = 0;
  const result = await runAgentTask({
    message: "Inspect the current screen and tell me what application is in front.",
    provider: "gemini",
    computerUse: true,
    complete: (prompt, context = {}) => complete("gemini", {}, key, prompt, {
      ...context,
      availableModels: models,
      computerUse: true,
      returnStructured: true,
      liveModeEnabled: true,
      systemInstruction: "Use computer_action exactly once with type take_screenshot and reason inspect screen, then use the supplied screenshot and return one concise sentence.",
    }),
    executeAction: async (action) => {
      assert.equal(action.type, "take_screenshot");
      const capture = await live.capture(action.reason, true);
      captures += 1;
      const image = { data: fs.readFileSync(capture.file).toString("base64"), mimeType: "image/png" };
      fs.rmSync(capture.file, { force: true });
      return { ...capture, image };
    },
    confirmAction: async () => true,
  });
  assert.equal(captures, 1);
  assert.ok(result.text && !/MARJIN_ACTION|tool_call|JSON/i.test(result.text));
  live.blockAll();
  console.log("Live Gemini visual tool loop passed: authorized screenshot capture, image transmission, and clean final text.");
  app.quit();
}).catch((error) => {
  console.error("Live Gemini visual tool loop failed:", error.message);
  app.exit(1);
});
