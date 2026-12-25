const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { pipeline } = require("node:stream/promises");
const { Readable } = require("node:stream");

class LocalModelManager {
  constructor(baseDirectory = path.join(process.env.LOCALAPPDATA || process.env.APPDATA || process.cwd(), "Marjin", "Models")) {
    this.baseDirectory = baseDirectory;
  }

  modelPath(model) { return path.join(this.baseDirectory, model.relativePath); }

  async inspect(model) {
    const file = this.modelPath(model);
    if (!fs.existsSync(file)) return { state: "missing", path: file, bytes: 0 };
    const stat = await fsp.stat(file);
    if (model.sha256) {
      const digest = await this.hash(file);
      if (digest !== model.sha256) return { state: "corrupt", path: file, bytes: stat.size, sha256: digest };
    }
    return { state: "ready", path: file, bytes: stat.size };
  }

  async download(model, onProgress = () => {}, signal) {
    const target = this.modelPath(model);
    await downloadFile(model.url, target, { onProgress, signal, expectedBytes: model.bytes, sha256: model.sha256 });
    return target;
  }

  hash(file) {
    return new Promise((resolve, reject) => {
      const hash = crypto.createHash("sha256");
      const stream = fs.createReadStream(file);
      stream.on("data", (chunk) => hash.update(chunk));
      stream.on("error", reject);
      stream.on("end", () => resolve(hash.digest("hex")));
    });
  }
}

async function downloadFile(url, target, { onProgress = () => {}, signal, expectedBytes = 0, sha256 } = {}) {
  const temp = `${target}.${crypto.randomUUID()}.download`;
  await fsp.mkdir(path.dirname(target), { recursive: true });
  try {
    const response = await fetch(url, { signal, redirect: "follow" });
    if (!response.ok || !response.body) throw new Error(`Model download failed: HTTP ${response.status}`);
    const contentLength = Number(response.headers.get("content-length")) || 0;
    const total = contentLength || expectedBytes || 0;
    let received = 0;
    const progressStream = new (require("node:stream").Transform)({
      transform(chunk, _encoding, callback) {
        received += chunk.length;
        onProgress({ received, total, percent: total ? Math.min(100, Math.round(received / total * 100)) : null });
        callback(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(response.body), progressStream, fs.createWriteStream(temp), { signal });
    const stat = await fsp.stat(temp);
    if (!stat.size) throw new Error("The downloaded model asset is empty.");
    if (contentLength && stat.size !== contentLength) throw new Error(`Model download was incomplete (${stat.size} of ${contentLength} bytes).`);
    if (expectedBytes && Math.abs(stat.size - expectedBytes) > Math.max(1024 * 1024, expectedBytes * 0.02)) {
      throw new Error(`Model asset size verification failed (${stat.size} bytes; expected approximately ${expectedBytes}).`);
    }
    if (sha256) {
      const digest = await new LocalModelManager().hash(temp);
      if (digest !== sha256) throw new Error("Model checksum mismatch.");
    }
    await fsp.rename(temp, target);
    return { path: target, bytes: stat.size };
  } catch (error) {
    await fsp.rm(temp, { force: true }).catch(() => {});
    throw error;
  }
}

const KOKORO_REPO = "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main";
const KOKORO_VOICES = [
  "af", "af_alloy", "af_aoede", "af_bella", "af_heart", "af_jessica", "af_kore", "af_nicole", "af_nova", "af_river", "af_sarah", "af_sky",
  "am_adam", "am_echo", "am_eric", "am_fenrir", "am_liam", "am_michael", "am_onyx", "am_puck", "am_santa",
  "bf_alice", "bf_emma", "bf_isabella", "bf_lily", "bm_daniel", "bm_fable", "bm_george", "bm_lewis",
  "ef_dora", "em_alex", "em_santa", "ff_siwis", "hf_alpha", "hf_beta", "hm_omega", "hm_psi",
  "if_sara", "im_nicola", "jf_alpha", "jf_gongitsune", "jf_nezumi", "jf_tebukuro", "jm_kumo",
  "pf_dora", "pm_alex", "pm_santa", "zf_xiaobei", "zf_xiaoni", "zf_xiaoxiao", "zf_xiaoyi", "zm_yunjian", "zm_yunxi", "zm_yunxia", "zm_yunyang",
];
const KOKORO_ASSETS = [
  { path: "config.json", bytes: 44 },
  { path: "tokenizer.json", bytes: 3584 },
  { path: "tokenizer_config.json", bytes: 113 },
  { path: "onnx/model_quantized.onnx", bytes: 92_400_000 },
  ...KOKORO_VOICES.map((voice) => ({ path: `voices/${voice}.bin`, bytes: 534_000 })),
];

class KokoroModelInstaller {
  constructor(modelDirectory = path.join(process.env.LOCALAPPDATA || process.env.APPDATA || process.cwd(), "Marjin", "Models", "kokoro-82m")) {
    this.modelDirectory = modelDirectory;
    this.installPromise = null;
  }

  async inspect() {
    const required = KOKORO_ASSETS.map((asset) => path.join(this.modelDirectory, asset.path));
    const missing = [];
    let bytes = 0;
    for (let index = 0; index < required.length; index += 1) {
      const file = required[index];
      const asset = KOKORO_ASSETS[index];
      try {
        const stat = await fsp.stat(file);
        const tolerance = Math.max(64 * 1024, asset.bytes * 0.05);
        if (!stat.isFile() || stat.size === 0 || Math.abs(stat.size - asset.bytes) > tolerance) missing.push(path.relative(this.modelDirectory, file));
        else bytes += stat.size;
      } catch { missing.push(path.relative(this.modelDirectory, file)); }
    }
    return { state: missing.length ? (bytes ? "incomplete" : "missing") : "ready", installed: missing.length === 0, bytes, missing, path: this.modelDirectory, voices: KOKORO_VOICES };
  }

  async install(onProgress = () => {}, signal) {
    if (this.installPromise) return this.installPromise;
    this.installPromise = this.performInstall(onProgress, signal).finally(() => { this.installPromise = null; });
    return this.installPromise;
  }

  async performInstall(onProgress, signal) {
    await fsp.mkdir(this.modelDirectory, { recursive: true });
    const total = KOKORO_ASSETS.reduce((sum, asset) => sum + asset.bytes, 0);
    let completed = 0;
    for (const asset of KOKORO_ASSETS) {
      if (signal?.aborted) throw Object.assign(new Error("Model installation cancelled."), { name: "AbortError" });
      const target = path.join(this.modelDirectory, asset.path);
      try {
        const stat = await fsp.stat(target);
        if (stat.isFile() && stat.size > 0 && Math.abs(stat.size - asset.bytes) <= Math.max(64 * 1024, asset.bytes * 0.05)) {
          completed += stat.size;
          continue;
        }
      } catch {}
      const result = await downloadFile(`${KOKORO_REPO}/${asset.path}`, target, {
        signal,
        expectedBytes: asset.bytes,
        onProgress: (progress) => onProgress({ file: asset.path, received: completed + progress.received, total, percent: Math.min(100, Math.round((completed + progress.received) / total * 100)) }),
      });
      completed += result.bytes;
    }
    const status = await this.inspect();
    if (!status.installed) throw new Error(`Kokoro installation is incomplete. Missing: ${status.missing.slice(0, 5).join(", ")}`);
    onProgress({ file: "complete", received: total, total, percent: 100 });
    return status;
  }
}

const LINNET_REPO = "https://huggingface.co/VoxRT/linnet-en-35m/resolve/main";
const LINNET_ASSETS = [
  { path: "linnet-en-35m.fp16.safetensors", bytes: 83_075_620 },
  { path: "tokenizer.model", bytes: 102_000 },
  { path: "voices/linnet-en-m1.npy", bytes: 14_700 },
  { path: "voices/linnet-en-f1.npy", bytes: 14_700 },
  { path: "LICENSE", bytes: 11_400 },
  { path: "NOTICE", bytes: 574 },
];

class LinnetModelInstaller {
  constructor(modelDirectory = path.join(process.env.LOCALAPPDATA || process.env.APPDATA || process.cwd(), "Marjin", "Models", "linnet-en-35m")) {
    this.modelDirectory = modelDirectory;
    this.installPromise = null;
  }

  async checksumManifest() {
    const file = path.join(this.modelDirectory, "SHA256SUMS");
    try { return await fsp.readFile(file, "utf8"); } catch { return ""; }
  }

  async inspect() {
    const manifest = await this.checksumManifest();
    const checksums = new Map([...manifest.matchAll(/^([a-f0-9]{64})\s+\*?(.+?)\s*$/gmi)].map((match) => [match[2].replaceAll("\\", "/"), match[1].toLowerCase()]));
    const missing = [];
    let bytes = 0;
    for (const asset of LINNET_ASSETS) {
      const file = path.join(this.modelDirectory, asset.path);
      try {
        const stat = await fsp.stat(file);
        const tolerance = Math.max(64 * 1024, asset.bytes * 0.05);
        if (!stat.isFile() || !stat.size || Math.abs(stat.size - asset.bytes) > tolerance) {
          missing.push(asset.path);
          continue;
        }
        const expectedHash = checksums.get(asset.path);
        if (!expectedHash) { missing.push(`${asset.path} (checksum missing)`); continue; }
        const actualHash = await new LocalModelManager().hash(file);
        if (actualHash !== expectedHash) { missing.push(`${asset.path} (checksum mismatch)`); continue; }
        bytes += stat.size;
      } catch { missing.push(asset.path); }
    }
    const manifestPresent = Boolean(manifest.trim());
    if (!manifestPresent) missing.push("SHA256SUMS");
    return { state: missing.length ? (bytes ? "incomplete" : "missing") : "ready", installed: missing.length === 0, bytes, missing, path: this.modelDirectory, voices: ["linnet-en-m1", "linnet-en-f1"] };
  }

  async install(onProgress = () => {}, signal) {
    if (this.installPromise) return this.installPromise;
    this.installPromise = this.performInstall(onProgress, signal).finally(() => { this.installPromise = null; });
    return this.installPromise;
  }

  async performInstall(onProgress, signal) {
    await fsp.mkdir(this.modelDirectory, { recursive: true });
    const sumsPath = path.join(this.modelDirectory, "SHA256SUMS");
    try { await fsp.access(sumsPath); }
    catch { await downloadFile(`${LINNET_REPO}/SHA256SUMS`, sumsPath, { signal, expectedBytes: 678, onProgress: (p) => onProgress({ file: "SHA256SUMS", ...p }) }); }
    const manifest = await fsp.readFile(sumsPath, "utf8");
    const checksums = new Map([...manifest.matchAll(/^([a-f0-9]{64})\s+\*?(.+?)\s*$/gmi)].map((match) => [match[2].replaceAll("\\", "/"), match[1].toLowerCase()]));
    const total = LINNET_ASSETS.reduce((sum, asset) => sum + asset.bytes, 0);
    let completed = 0;
    for (const asset of LINNET_ASSETS) {
      if (signal?.aborted) throw Object.assign(new Error("Linnet installation cancelled."), { name: "AbortError" });
      const expectedHash = checksums.get(asset.path);
      if (!expectedHash) throw new Error(`Linnet checksum manifest does not contain ${asset.path}.`);
      const target = path.join(this.modelDirectory, asset.path);
      let valid = false;
      try {
        const stat = await fsp.stat(target);
        if (stat.isFile() && Math.abs(stat.size - asset.bytes) <= Math.max(64 * 1024, asset.bytes * 0.05)) {
          valid = (await new LocalModelManager().hash(target)) === expectedHash;
          if (valid) completed += stat.size;
        }
      } catch {}
      if (valid) continue;
      const result = await downloadFile(`${LINNET_REPO}/${asset.path}`, target, {
        signal, expectedBytes: asset.bytes, sha256: expectedHash,
        onProgress: (progress) => onProgress({ file: asset.path, received: completed + progress.received, total, percent: Math.min(100, Math.round((completed + progress.received) / total * 100)) }),
      });
      completed += result.bytes;
    }
    const status = await this.inspect();
    if (!status.installed) throw new Error(`Linnet installation is incomplete. Missing or invalid: ${status.missing.join(", ")}`);
    onProgress({ file: "complete", received: total, total, percent: 100 });
    return status;
  }
}

const MODEL_CATALOG = {
  "whisper-base.en": {
    relativePath: path.join("whisper", "ggml-base.en.bin"),
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin",
    bytes: 142 * 1024 * 1024,
    license: "MIT",
  },
  "whisper-small.en": {
    relativePath: path.join("whisper", "ggml-small.en.bin"),
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.en.bin",
    bytes: 466 * 1024 * 1024,
    license: "MIT",
  },
};

module.exports = { LocalModelManager, KokoroModelInstaller, LinnetModelInstaller, KOKORO_VOICES, KOKORO_ASSETS, LINNET_ASSETS, MODEL_CATALOG, downloadFile };
