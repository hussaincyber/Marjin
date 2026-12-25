const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { KokoroTTS } = require("kokoro-js");
const { ITextToSpeechEngine } = require("./contracts");

const DEFAULT_MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";
const DEFAULT_VOICE = "bm_george";

class KokoroEngine extends ITextToSpeechEngine {
  constructor({ modelId = DEFAULT_MODEL_ID, modelPath = null, dtype = "q8", voice = DEFAULT_VOICE, speed = 0.95 } = {}) {
    super();
    this.config = { modelId, modelPath, dtype, voice, speed };
    this.tts = null;
    this.initialization = null;
    this.generation = 0;
  }

  configure(options = {}) {
    if (typeof options.voice === "string" && options.voice.trim()) {
      this.config.voice = options.voice.trim().slice(0, 80);
    }
    if (options.speed !== undefined && Number.isFinite(Number(options.speed))) {
      this.config.speed = Math.max(0.5, Math.min(2, Number(options.speed)));
    }
  }

  async initialize() {
    if (this.tts) {
      return { engine: "kokoro-js", model: this.config.modelId, voice: this.config.voice };
    }
    if (!this.initialization) {
      const modelSource = this.config.modelPath || this.config.modelId;
      if (this.config.modelPath) {
        const required = ["config.json", "tokenizer.json", path.join("onnx", "model_quantized.onnx"), path.join("voices", `${this.config.voice}.bin`)];
        for (const relative of required) {
          try { await fs.access(path.join(this.config.modelPath, relative)); }
          catch { throw new Error(`Kokoro is not ready: missing ${relative}. Install Kokoro 82M from Settings → Voice & Speech.`); }
        }
      }
      this.initialization = KokoroTTS.from_pretrained(modelSource, {
        dtype: this.config.dtype,
        device: "cpu",
      }).then((instance) => {
        this.tts = instance;
        return instance;
      }).catch((error) => {
        this.initialization = null;
        throw new Error(`Kokoro could not load its local speech model: ${error.message}`);
      });
    }
    await this.initialization;
    return { engine: "kokoro-js", model: this.config.modelId, voice: this.config.voice };
  }

  async generate(text, options = {}) {
    const value = String(text || "").trim();
    if (!value || value.length > 5000) {
      throw new Error("Speech text must contain between 1 and 5,000 characters");
    }
    const generation = this.generation;
    await this.initialize();
    if (generation !== this.generation) {
      const error = new Error("Kokoro speech generation was cancelled");
      error.name = "AbortError";
      throw error;
    }
    const voice = options.voice || this.config.voice;
    const speed = options.speed ?? this.config.speed;
    const audio = await this.tts.generate(value, { voice, speed });
    if (generation !== this.generation) {
      const error = new Error("Kokoro speech generation was cancelled");
      error.name = "AbortError";
      throw error;
    }
    return audio;
  }

  async *synthesize(text, options = {}) {
    const audio = await this.generate(text, options);
    yield { sampleRate: audio.sampling_rate || audio.sampleRate || 24000, audio: audio.audio, text: String(text || "") };
  }

  async synthesizeToBuffer(text, options = {}) {
    const audio = await this.generate(text, options);
    const output = path.join(os.tmpdir(), `marjin-kokoro-${crypto.randomUUID()}.wav`);
    try {
      await Promise.resolve(audio.save(output));
      return await fs.readFile(output);
    } finally {
      await fs.rm(output, { force: true }).catch(() => {});
    }
  }

  async audition(voice, text) {
    return this.synthesizeToBuffer(text, { voice: voice || this.config.voice });
  }

  async stop() {
    this.generation += 1;
  }

  async dispose() {
    this.generation += 1;
    this.tts = null;
    this.initialization = null;
  }
}

module.exports = { KokoroEngine, DEFAULT_MODEL_ID, DEFAULT_VOICE };
