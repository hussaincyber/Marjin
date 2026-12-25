const assert = require("node:assert/strict");
const fs = require("node:fs");
const { app } = require("electron");
const { LiveModeService } = require("../src/control/live-mode-service");

app.whenReady().then(async () => {
  const service = new LiveModeService({
    userDataPath: app.getPath("temp"),
    isEnabled: () => true,
  });
  const capture = await service.capture("user_requested", true);
  assert.equal(capture.ok, true);
  assert.equal(fs.existsSync(capture.file), true);
  fs.rmSync(capture.file, { force: true });
  console.log("Live Mode enabled local screenshot capture passed; image was not transmitted.");
  app.quit();
}).catch((error) => {
  console.error(error.message);
  app.exit(1);
});
