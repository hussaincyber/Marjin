import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { LinnetModelInstaller, LINNET_ASSETS } = require("../src/voice/model-manager.js");
const root = await fs.mkdtemp(path.join(os.tmpdir(), "marjin-linnet-installer-"));
try {
  const lines = [];
  for (const asset of LINNET_ASSETS) {
    const file = path.join(root, asset.path);
    await fs.mkdir(path.dirname(file), { recursive: true });
    const handle = await fs.open(file, "w");
    await handle.truncate(asset.bytes);
    await handle.close();
    const hash = crypto.createHash("sha256").update(await fs.readFile(file)).digest("hex");
    lines.push(`${hash}  ${asset.path}`);
  }
  await fs.writeFile(path.join(root, "SHA256SUMS"), `${lines.join("\n")}\n`);
  const installer = new LinnetModelInstaller(root);
  let status = await installer.inspect();
  assert.equal(status.state, "ready");
  assert.equal(status.installed, true);
  assert.deepEqual(status.voices, ["linnet-en-m1", "linnet-en-f1"]);
  await fs.writeFile(path.join(root, "voices", "linnet-en-m1.npy"), "tampered");
  status = await installer.inspect();
  assert.equal(status.state, "incomplete");
  assert.ok(status.missing.some((item) => item.includes("checksum mismatch")));
  console.log("Linnet installer fixtures passed: v2 asset manifest, both voices, SHA-256 validation, and tamper detection.");
} finally { await fs.rm(root, { recursive: true, force: true }); }
