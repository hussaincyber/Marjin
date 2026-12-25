const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
let electronScreen = null;
try { electronScreen = require("electron").screen || null; } catch {}

const RETENTION_MS = 6 * 60 * 60 * 1000;
const REASONS = new Set(["agent_context", "user_requested", "window_verification"]);

function encodePowerShell(script) {
  return Buffer.from(script, "utf16le").toString("base64");
}

function normalizeReason(reason) {
  const value = String(reason || "").trim();
  if (REASONS.has(value)) return value;
  return "agent_context";
}

class LiveModeService {
  constructor({ userDataPath, isEnabled, onStateChange, screen: screenApi } = {}) {
    this.userDataPath = userDataPath;
    this.screen = screenApi || electronScreen;
    this.isEnabled = isEnabled || (() => false);
    this.onStateChange = onStateChange || (() => {});
    this.active = false;
    this.captureInProgress = false;
    this.captureProcess = null;
    this.epoch = 0;
  }

  state() {
    return {
      enabled: Boolean(this.isEnabled()),
      active: Boolean(this.active && this.isEnabled()),
      retentionHours: 6,
      epoch: this.epoch,
    };
  }

  assertAuthorized(expectedEpoch) {
    if (!this.isEnabled()) {
      this.blockAll();
      throw new Error("Live Mode is off; screenshot capture and transmission are blocked");
    }
    if (expectedEpoch !== undefined && expectedEpoch !== this.epoch) {
      const error = new Error("Screenshot request cancelled because Live Mode changed");
      error.name = "AbortError";
      throw error;
    }
  }

  setActive(active) {
    this.active = Boolean(active && this.isEnabled());
    this.onStateChange(this.state());
    return this.state();
  }

  async capture(reason, _ignoredAuthorized = true, signal) {
    const startEpoch = this.epoch;
    this.assertAuthorized(startEpoch);
    const safeReason = normalizeReason(reason);
    if (process.platform !== "win32") throw new Error("Authorized screenshots are available on Windows only");
    if (signal?.aborted) {
      const error = new Error("Screenshot capture cancelled");
      error.name = "AbortError";
      throw error;
    }
    if (this.captureInProgress) throw new Error("A screenshot is already being captured");
    this.captureInProgress = true;
    this.setActive(true);
    try {
      if (!this.screen?.getPrimaryDisplay) throw new Error("Electron display capture is unavailable");
      const display = this.screen.getPrimaryDisplay();
      const scale = Number(display.scaleFactor || 1);
      const area = display.bounds;
      const physX = Math.round(area.x * scale);
      const physY = Math.round(area.y * scale);
      const physW = Math.round(area.width * scale);
      const physH = Math.round(area.height * scale);
      const dir = this.capturesDir();
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `capture-${Date.now()}.png`);
      const fileB64 = Buffer.from(file, "utf8").toString("base64");
      const script = `
$ErrorActionPreference = 'Stop'
$targetFile = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${fileB64}'))
Add-Type -Name Dpi -Namespace Marjin -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'
[Marjin.Dpi]::SetProcessDPIAware() | Out-Null
Add-Type -AssemblyName System.Drawing
$bounds = [System.Drawing.Rectangle]::new(${physX}, ${physY}, ${physW}, ${physH})
$bitmap = [System.Drawing.Bitmap]::new($bounds.Width, $bounds.Height)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
$bitmap.Save($targetFile, [System.Drawing.Imaging.ImageFormat]::Png)
$graphics.Dispose(); $bitmap.Dispose()
`;
      await new Promise((resolve, reject) => {
        const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encodePowerShell(script)], { windowsHide: true });
        this.captureProcess = child;
        let error = "";
        let settled = false;
        const finish = (fn, value) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          signal?.removeEventListener("abort", onAbort);
          this.captureProcess = null;
          fn(value);
        };
        const onAbort = () => {
          child.kill();
          const cancelled = new Error("Screenshot capture cancelled");
          cancelled.name = "AbortError";
          finish(reject, cancelled);
        };
        child.stderr.on("data", (chunk) => { error += chunk.toString(); });
        const timer = setTimeout(() => { child.kill(); finish(reject, new Error("Screenshot timed out")); }, 15000);
        child.on("error", (err) => finish(reject, err));
        child.on("close", (code) => {
          if (code) finish(reject, new Error(error.trim() || "Screenshot failed"));
          else finish(resolve);
        });
        signal?.addEventListener("abort", onAbort, { once: true });
      });
      if (!this.isEnabled() || startEpoch !== this.epoch) {
        try { fs.rmSync(file, { force: true }); } catch {}
        this.assertAuthorized(startEpoch);
      }
      setTimeout(() => { try { fs.rmSync(file, { force: true }); } catch {} }, RETENTION_MS).unref();
      return { ok: true, file, expiresAt: Date.now() + RETENTION_MS, reason: safeReason, epoch: startEpoch };
    } finally {
      this.captureInProgress = false;
      this.setActive(false);
    }
  }

  capturesDir() {
    return path.join(this.userDataPath, "live-captures");
  }

  purgeCaptures() {
    try {
      const dir = this.capturesDir();
      if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    } catch {}
  }

  blockAll() {
    this.epoch += 1;
    this.active = false;
    if (this.captureProcess) {
      try { this.captureProcess.kill(); } catch {}
      this.captureProcess = null;
    }
    this.purgeCaptures();
    this.onStateChange(this.state());
  }
}

module.exports = { LiveModeService, RETENTION_MS, REASONS, normalizeReason };
