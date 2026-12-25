const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const main = fs.readFileSync(path.join(root, "main.cjs"), "utf8");
const css = fs.readFileSync(path.join(root, "src/frontend/pill.css"), "utf8");
const pill = fs.readFileSync(path.join(root, "src/frontend/pill.js"), "utf8");
assert.match(main, /const\s+\{\s*spawn\s*\}\s*=\s*require\(["']node:child_process["']\)/);
assert.match(main, /spawn\("cmd\.exe"/);
assert.match(css, /body\[data-avatar="gemini"\]\s+\.flame\s*\{\s*display:\s*none\s*!important;/);
assert.match(pill, /playUiSound\("open"\)/);
assert.match(pill, /playUiSound\("error"\)/);
for (const file of ["ui-open.mp3", "ui-error.mp3"]) {
  assert.ok(fs.statSync(path.join(root, "src/frontend/assets", file)).size > 1000);
}
console.log("Marjin recent-fix checks passed.");
