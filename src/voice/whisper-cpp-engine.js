const { spawn } = require("node:child_process");
const { ISpeechToTextEngine } = require("./contracts");

class WhisperCppEngine extends ISpeechToTextEngine {
  constructor({ executable, model, language = "en", threads = 4 } = {}) {
    super();
    this.executable = executable;
    this.model = model;
    this.language = language;
    this.threads = threads;
    this.cancelled = false;
  }

  async initialize() {
    if (!this.executable) throw new Error("Whisper.cpp executable is not configured");
    if (!this.model) throw new Error("Whisper.cpp model is not configured");
    return { engine: "whisper.cpp", model: this.model, partialResults: false };
  }

  async transcribe(wavFile, { onPartial } = {}) {
    await this.initialize();
    this.cancelled = false;
    return new Promise((resolve, reject) => {
      const process = spawn(this.executable, ["-m", this.model, "-f", wavFile, "-l", this.language, "-t", String(this.threads), "--no-timestamps"], { windowsHide: true });
      let output = "";
      let error = "";
      process.stdout.on("data", (chunk) => { output += chunk.toString(); onPartial?.(output.trim()); });
      process.stderr.on("data", (chunk) => { error += chunk.toString(); });
      process.on("error", reject);
      process.on("close", (code) => code === 0 ? resolve({ text: output.trim(), partialResults: false }) : reject(new Error(error || `whisper.cpp exited with ${code}`)));
      this.cancel = () => { this.cancelled = true; process.kill(); };
    });
  }
  async startSession() { throw new Error("Streaming capture is provided by AudioCaptureService; use transcribe for the initial engine."); }
  async pushAudio() { throw new Error("Whisper.cpp initial adapter accepts finalized 16 kHz mono WAV input."); }
  async stopSession() { return null; }
  async cancel() { this.cancel?.(); }
  async dispose() { await this.cancel(); }
}

module.exports = { WhisperCppEngine };
