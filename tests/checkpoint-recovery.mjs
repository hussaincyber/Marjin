import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { createCheckpoint, markCheckpoint, restoreCheckpoint } = require("../scripts/checkpoint.cjs");
const relative = "tests/.checkpoint-recovery-fixture.txt";
const file = path.join(process.cwd(), relative);
const checkpointIds = [];
try {
  await fs.writeFile(file, "before task");
  const first = await createCheckpoint([relative], "fixture recovery test");
  checkpointIds.push(first.id);
  await fs.writeFile(file, "task change");
  await markCheckpoint(first.id);
  await restoreCheckpoint(first.id);
  assert.equal(await fs.readFile(file, "utf8"), "before task");

  const second = await createCheckpoint([relative], "protect user changes");
  checkpointIds.push(second.id);
  await fs.writeFile(file, "agent change");
  await markCheckpoint(second.id);
  await fs.writeFile(file, "user edit after checkpoint");
  await assert.rejects(() => restoreCheckpoint(second.id), /changed after this task checkpoint/);
  assert.equal(await fs.readFile(file, "utf8"), "user edit after checkpoint");
  console.log("Checkpoint recovery fixtures passed: scoped restore and protection against overwriting subsequent user edits.");
} finally {
  await fs.rm(file, { force: true });
  const checkpointRoot = path.join(process.cwd(), ".marjin", "recovery", "checkpoints");
  for (const id of checkpointIds) await fs.rm(path.join(checkpointRoot, id), { recursive: true, force: true });
}
