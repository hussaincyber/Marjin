const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const output = path.join(root, "release", "Marjin-source-1.0.0.zip");
const files = [
  "main.cjs", "preload.cjs", "package.json", "package-lock.json",
  "src", "docs", "tests", "scripts", "native", ".github", ".marjin/memory", ".marjin/recovery/checkpoints", "GUI-References", ".env.example", ".gitignore",
  "PROJECT-STATUS.md", "IMPLEMENTATION-REPORT.md", "FINAL-RELEASE-REPORT.md", "REPAIR-REPORT.md", "README.md", "config.example.toml",
];
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.rmSync(output, { force: true });
if (process.platform === "win32") {
  // tar.exe includes dot-directories such as .marjin; Compress-Archive silently skips hidden paths.
  // Keep Cargo build artifacts (target/) out of the source archive; they are rebuilt by npm run build:linnet.
  const exclude = ["--exclude", "native/linnet-sidecar/target"];
  execFileSync("tar.exe", ["-a", "-c", "-f", output, ...exclude, ...files], { cwd: root, stdio: "inherit" });
} else {
  execFileSync("zip", ["-r", output, ...files], { cwd: root, stdio: "inherit" });
}
console.log(`Created ${output}`);
