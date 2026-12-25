import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { LinnetEngine } = require("../src/voice/linnet-engine.js");
const root = await fs.mkdtemp(path.join(os.tmpdir(), "marjin-linnet-engine-"));
try {
  await fs.mkdir(path.join(root, "voices"), { recursive: true });
  await fs.writeFile(path.join(root, "linnet-en-35m.fp16.safetensors"), "weights");
  await fs.writeFile(path.join(root, "tokenizer.model"), "tokenizer");
  await fs.writeFile(path.join(root, "voices", "linnet-en-m1.npy"), "voice");
  await fs.writeFile(path.join(root, "voices", "linnet-en-f1.npy"), "voice");
  const engine = new LinnetEngine({
    modelDirectory: root,
    binaryPath: process.execPath,
    binaryArgs: [path.join(process.cwd(), "tests", "fixtures", "linnet-sidecar-fixture.cjs")],
  });
  const ready = await engine.initialize();
  assert.equal(ready.engine, "linnet-rust");
  assert.equal(ready.sampleRate, 24000);
  const audio = await engine.synthesizeToBuffer("Hello from Marjin.");
  assert.equal(audio.toString(), "fixture-wav");
  const pending = engine.synthesizeToBuffer("Cancel this request.");
  await engine.stop();
  await assert.rejects(pending, (error) => error.name === "AbortError");
  await engine.dispose();
  console.log("Linnet engine fixtures passed: persistent sidecar startup, JSON-line synthesis, audio buffer, and cancellation guard.");
} finally { await fs.rm(root, { recursive: true, force: true }); }
