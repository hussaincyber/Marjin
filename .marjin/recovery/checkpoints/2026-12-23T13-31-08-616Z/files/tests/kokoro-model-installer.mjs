import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { KokoroModelInstaller, KOKORO_ASSETS, KOKORO_VOICES, downloadFile } = require("../src/voice/model-manager.js");

const root = await fs.mkdtemp(path.join(os.tmpdir(), "marjin-kokoro-installer-"));
try {
  const installer = new KokoroModelInstaller(root);
  let status = await installer.inspect();
  assert.equal(status.state, "missing");
  assert.equal(status.installed, false);
  assert.ok(KOKORO_VOICES.includes("bm_george"));
  assert.ok(KOKORO_VOICES.includes("af_heart"));
  assert.ok(KOKORO_ASSETS.some((asset) => asset.path === "onnx/model_quantized.onnx"));

  for (const asset of KOKORO_ASSETS) {
    const target = path.join(root, asset.path);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const handle = await fs.open(target, "w");
    await handle.truncate(asset.bytes);
    await handle.close();
  }
  status = await installer.inspect();
  assert.equal(status.state, "ready");
  assert.equal(status.installed, true);
  assert.equal(status.missing.length, 0);

  await fs.truncate(path.join(root, "onnx", "model_quantized.onnx"), 10);
  status = await installer.inspect();
  assert.equal(status.state, "incomplete", "truncated model files must not be reported as ready");

  const target = path.join(root, "download-test", "asset.bin");
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(Buffer.from("test"), { status: 200, headers: { "content-length": "4" } });
    const result = await downloadFile("https://fixture.invalid/asset.bin", target, { expectedBytes: 4 });
    assert.equal((await fs.readFile(result.path)).toString(), "test");
  } finally { globalThis.fetch = originalFetch; }

  console.log(`Kokoro installer fixtures passed: ${KOKORO_ASSETS.length} required assets, voice catalog, completeness verification, and atomic downloads.`);
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
