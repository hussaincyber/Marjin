const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { executeWindowsAction } = require("../src/control/windows-actions");

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function run() {
  if (process.platform !== "win32") {
    console.log("Windows action execution test skipped outside Windows.");
    return;
  }
  const target = path.join(os.homedir(), "Desktop", `Marjin-control-test-${Date.now()}.txt`);
  let notepadTitle = "";
  let calculatorTitle = "";
  let notepadPid = 0;
  let calculatorPid = 0;
  let calculatorWasOpen = false;
  try {
    const initialWindows = await executeWindowsAction({ type: "list_windows" });
    calculatorWasOpen = initialWindows.data.windows.some((item) => /^Calculator$/i.test(item.title));
    const launchedNotepad = await executeWindowsAction({ type: "launch_application", application: "notepad" });
    assert.equal(launchedNotepad.ok, true);
    notepadPid = launchedNotepad.data.pid;
    await wait(1600);

    let notepad;
    for (let attempt = 0; attempt < 8 && !notepad; attempt += 1) {
      const windows = await executeWindowsAction({ type: "list_windows" });
      notepad = windows.data.windows.find((item) => /notepad/i.test(item.title));
      if (!notepad) await wait(500);
    }
    assert.ok(notepad, "Notepad should appear in the visible window list");
    notepadTitle = notepad.title;
    assert.equal((await executeWindowsAction({ type: "focus_window", title: notepadTitle })).ok, true);
    assert.equal((await executeWindowsAction({ type: "keyboard_type", text: "Marjin computer-control smoke test." })).ok, true);
    assert.equal((await executeWindowsAction({ type: "keyboard_press", key: "ALT+F" })).ok, true);
    assert.equal((await executeWindowsAction({ type: "keyboard_press", key: "A" })).ok, true);
    await wait(700);
    const saveWindows = await executeWindowsAction({ type: "list_windows" });
    const saveDialog = saveWindows.data.windows.find((item) => /^Save As$/i.test(item.title));
    assert.ok(saveDialog, "Notepad Save As dialog should appear");
    assert.equal((await executeWindowsAction({ type: "focus_window", title: saveDialog.title })).ok, true);
    assert.equal((await executeWindowsAction({ type: "keyboard_type", text: target })).ok, true);
    assert.equal((await executeWindowsAction({ type: "keyboard_press", key: "ENTER" })).ok, true);
    await wait(900);
    assert.equal(fs.existsSync(target), true, "Notepad should save the test file");

    const active = await executeWindowsAction({ type: "get_active_window" });
    assert.equal(active.ok, true);
    assert.ok(active.data.window?.title);

    const launchedCalculator = await executeWindowsAction({ type: "launch_application", application: "calculator" });
    assert.equal(launchedCalculator.ok, true);
    calculatorPid = launchedCalculator.data.pid;
    await wait(1200);
    const afterCalculator = await executeWindowsAction({ type: "list_windows" });
    const calculator = afterCalculator.data.windows.find((item) => /calculator/i.test(item.title));
    assert.ok(calculator, "Calculator should appear in the visible window list");
    calculatorTitle = calculator.title;

    const opened = await executeWindowsAction({ type: "open_url", url: "https://www.youtube.com" });
    assert.equal(opened.ok, true);
    assert.equal(opened.data.url, "https://www.youtube.com/");
    console.log("Live Windows actions passed: Notepad launch/type/save/verify, Calculator launch/window listing, active-window query, YouTube default-browser open.");
  } finally {
    try {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const windows = (await executeWindowsAction({ type: "list_windows" })).data.windows;
        for (const item of windows.filter((window) =>
          window.pid === notepadPid ||
          window.pid === calculatorPid ||
          (!calculatorWasOpen && /^Calculator$/i.test(window.title)))) {
          try {
            await executeWindowsAction({ type: "focus_window", title: item.title });
            const active = await executeWindowsAction({ type: "get_active_window" });
            if (active.data.window?.hwnd === item.hwnd) {
              await executeWindowsAction({ type: "keyboard_press", key: "ALT+F4" });
              await wait(300);
              console.log(`Closed test window: ${item.title}`);
            }
          } catch {}
        }
        await wait(250);
      }
    } catch {}
    try { fs.rmSync(target, { force: true }); } catch {}
  }
}

run().catch((error) => {
  console.error(`Live Windows action test failed: ${error.message}`);
  process.exitCode = 1;
});
