const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const { ITextToSpeechEngine } = require("./contracts");

class LinnetEngine extends ITextToSpeechEngine {
  constructor({ modelDirectory, binaryPath, binaryArgs = [], voice = "linnet-en-m1" } = {}) {
    super();
    this.modelDirectory = modelDirectory;
    this.binaryPath = binaryPath;
    this.binaryArgs = binaryArgs;
    this.voice = voice;
    this.child = null;
    this.readyPromise = null;
    this.buffer = "";
    this.pending = new Map();
    this.generation = 0;
  }

  configure(options = {}) {
    if (["linnet-en-m1", "linnet-en-f1"].includes(options.voice)) this.voice = options.voice;
  }

  async initialize() {
    if (this.child && this.child.exitCode === null) return { engine: "linnet-rust", voice: this.voice };
    if (this.readyPromise) return this.readyPromise;
    const required = ["linnet-en-35m.fp16.safetensors", "tokenizer.model", path.join("voices", `${this.voice}.npy`)];
    for (const relative of required) {
      try { await fs.promises.access(path.join(this.modelDirectory, relative)); }
      catch { throw new Error(`Linnet is not installed: missing ${relative}. Install Linnet EN 35M from Settings → Voice & Speech.`); }
    }
    try { await fs.promises.access(this.binaryPath); }
    catch { throw new Error("Linnet Rust runtime is not built. Build the Windows x64 sidecar with the supplied Rust toolchain before using Linnet."); }

    this.readyPromise = new Promise((resolve, reject) => {
      const child = spawn(this.binaryPath, [...this.binaryArgs,
        path.join(this.modelDirectory, "linnet-en-35m.fp16.safetensors"),
        path.join(this.modelDirectory, "tokenizer.model"),
        path.join(this.modelDirectory, "voices"),
      ], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
      this.child = child;
      let settled = false;
      const readyTimeout = setTimeout(() => {
        if (!settled) { settled = true; reject(new Error("Linnet Rust runtime did not become ready within 60 seconds.")); child.kill(); }
      }, 60_000);
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        this.buffer += chunk;
        let boundary;
        while ((boundary = this.buffer.indexOf("\n")) >= 0) {
          const line = this.buffer.slice(0, boundary).trim();
          this.buffer = this.buffer.slice(boundary + 1);
          if (!line) continue;
          let message;
          try { message = JSON.parse(line); } catch { continue; }
          if (message.type === "ready") {
            if (!settled) { settled = true; clearTimeout(readyTimeout); resolve({ engine: "linnet-rust", sampleRate: message.sampleRate || 24000, voice: this.voice }); }
            continue;
          }
          if (message.type === "fatal") {
            if (!settled) { settled = true; clearTimeout(readyTimeout); reject(new Error(message.error || "Linnet runtime failed to initialize.")); }
            continue;
          }
          const pending = this.pending.get(message.id);
          if (pending) {
            this.pending.delete(message.id);
            if (message.ok) pending.resolve(Buffer.from(message.audio || "", "base64"));
            else pending.reject(new Error(message.error || "Linnet synthesis failed."));
          }
        }
      });
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", () => {});
      child.once("error", (error) => {
        if (!settled) { settled = true; clearTimeout(readyTimeout); reject(new Error(`Could not start Linnet Rust runtime: ${error.message}`)); }
        this.rejectPending(error);
      });
      child.once("exit", (code, signal) => {
        if (!settled) { settled = true; clearTimeout(readyTimeout); reject(new Error(`Linnet runtime exited before ready (code ${code ?? "unknown"}, signal ${signal || "none"}).`)); }
        this.child = null;
        this.readyPromise = null;
        this.rejectPending(new Error(`Linnet runtime stopped (code ${code ?? "unknown"}).`));
      });
    }).finally(() => { if (!this.child) this.readyPromise = null; });
    return this.readyPromise;
  }

  rejectPending(error) {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }

  async synthesizeToBuffer(text, options = {}) {
    const value = String(text || "").trim();
    if (!value || value.length > 12_000) throw new Error("Speech text must contain between 1 and 12,000 characters.");
    const generation = this.generation;
    await this.initialize();
    if (generation !== this.generation) throw Object.assign(new Error("Linnet speech generation was cancelled."), { name: "AbortError" });
    const id = crypto.randomUUID();
    const voice = options.voice || this.voice;
    const result = await new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.child.stdin.write(`${JSON.stringify({ type: "synthesize", id, text: value, voice })}\n`, (error) => {
        if (error) { this.pending.delete(id); reject(error); }
      });
    });
    if (generation !== this.generation) throw Object.assign(new Error("Linnet speech generation was cancelled."), { name: "AbortError" });
    return result;
  }

  async *synthesize(text, options = {}) {
    const audio = await this.synthesizeToBuffer(text, options);
    yield { sampleRate: 24000, audio, text: String(text || "") };
  }

  async audition(voice, text) { return this.synthesizeToBuffer(text, { voice: voice || this.voice }); }

  async stop() { this.generation += 1; }

  async dispose() {
    this.generation += 1;
    if (this.child && this.child.exitCode === null) {
      try { this.child.stdin.write(`${JSON.stringify({ type: "shutdown", id: "shutdown" })}\n`); } catch {}
      this.child.kill();
    }
    this.child = null;
    this.readyPromise = null;
    this.rejectPending(new Error("Linnet runtime disposed."));
  }
}

module.exports = { LinnetEngine };
