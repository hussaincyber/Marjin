const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

const root = path.resolve(__dirname, "..");
const checkpointRoot = path.join(root, ".marjin", "recovery", "checkpoints");

function safeProjectPath(relative) {
  if (typeof relative !== "string" || !relative.trim() || path.isAbsolute(relative)) throw new Error(`Invalid project-relative path: ${relative}`);
  const resolved = path.resolve(root, relative);
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) throw new Error(`Path escapes the project: ${relative}`);
  return resolved;
}

async function hashFile(file) {
  const digest = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) digest.update(chunk);
  return digest.digest("hex");
}

async function existsFile(file) {
  try {
    const stat = await fsp.lstat(file);
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error(`Checkpoint only supports regular files: ${path.relative(root, file)}`);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

async function readManifest(id) {
  if (!/^[a-zA-Z0-9._-]{1,100}$/.test(id)) throw new Error("Invalid checkpoint ID.");
  const directory = path.join(checkpointRoot, id);
  const manifestPath = path.join(directory, "checkpoint.json");
  const manifest = JSON.parse(await fsp.readFile(manifestPath, "utf8"));
  if (!Array.isArray(manifest.files)) throw new Error("Checkpoint manifest is invalid.");
  return { directory, manifestPath, manifest };
}

async function createCheckpoint(files, reason = "Before implementation") {
  if (!Array.isArray(files) || !files.length) throw new Error("Provide at least one file with --files.");
  const id = new Date().toISOString().replace(/[:.]/g, "-");
  const directory = path.join(checkpointRoot, id);
  await fsp.mkdir(path.join(directory, "files"), { recursive: true });
  const entries = [];
  for (const relative of [...new Set(files)]) {
    const source = safeProjectPath(relative);
    const exists = await existsFile(source);
    const entry = { path: relative.replaceAll("\\", "/"), existed: exists, beforeHash: null, afterHash: null, afterExisted: null };
    if (exists) {
      entry.beforeHash = await hashFile(source);
      const snapshot = safeProjectPath(path.relative(root, path.join(directory, "files", relative)));
      await fsp.mkdir(path.dirname(snapshot), { recursive: true });
      await fsp.copyFile(source, snapshot, fs.constants.COPYFILE_EXCL);
    }
    entries.push(entry);
  }
  const manifest = { id, createdAt: new Date().toISOString(), reason: String(reason).slice(0, 500), status: "prepared", files: entries };
  await fsp.writeFile(path.join(directory, "checkpoint.json"), JSON.stringify(manifest, null, 2), { flag: "wx" });
  return manifest;
}

async function markCheckpoint(id) {
  const { manifestPath, manifest } = await readManifest(id);
  if (manifest.status !== "prepared") throw new Error("Only a prepared checkpoint can be marked complete.");
  for (const entry of manifest.files) {
    const file = safeProjectPath(entry.path);
    entry.afterExisted = await existsFile(file);
    entry.afterHash = entry.afterExisted ? await hashFile(file) : null;
  }
  manifest.status = "complete";
  manifest.completedAt = new Date().toISOString();
  await fsp.writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  return manifest;
}

async function restoreCheckpoint(id) {
  const { directory, manifestPath, manifest } = await readManifest(id);
  if (manifest.status !== "complete") throw new Error("Checkpoint has no verified post-change hashes; refusing unsafe restore.");
  for (const entry of manifest.files) {
    const file = safeProjectPath(entry.path);
    const currentExists = await existsFile(file);
    const currentHash = currentExists ? await hashFile(file) : null;
    if (currentExists !== entry.afterExisted || currentHash !== entry.afterHash) {
      throw new Error(`Recovery refused: ${entry.path} changed after this task checkpoint. No files were restored.`);
    }
  }
  for (const entry of manifest.files) {
    const target = safeProjectPath(entry.path);
    if (!entry.existed) {
      await fsp.rm(target, { force: true });
      continue;
    }
    const snapshot = path.join(directory, "files", entry.path);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.copyFile(snapshot, target);
    if (await hashFile(target) !== entry.beforeHash) throw new Error(`Restored file failed verification: ${entry.path}`);
  }
  manifest.status = "restored";
  manifest.restoredAt = new Date().toISOString();
  await fsp.writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  return manifest;
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "create") {
    const filesIndex = args.indexOf("--files");
    const reasonIndex = args.indexOf("--reason");
    const files = filesIndex >= 0 ? (args[filesIndex + 1] || "").split(",").map((value) => value.trim()).filter(Boolean) : [];
    const reason = reasonIndex >= 0 ? args[reasonIndex + 1] : "Before implementation";
    const result = await createCheckpoint(files, reason);
    console.log(`Checkpoint prepared: ${result.id}\nRun: node scripts/checkpoint.cjs mark ${result.id} after the task passes tests.`);
  } else if (command === "mark") {
    const result = await markCheckpoint(args[0]);
    console.log(`Checkpoint marked complete: ${result.id}`);
  } else if (command === "restore") {
    const result = await restoreCheckpoint(args[0]);
    console.log(`Restored ${result.files.length} task-scoped files from ${result.id}.`);
  } else {
    console.log("Usage:\n  node scripts/checkpoint.cjs create --files src/a.js,src/b.js --reason \"Task name\"\n  node scripts/checkpoint.cjs mark <checkpoint-id>\n  node scripts/checkpoint.cjs restore <checkpoint-id>");
    process.exitCode = 2;
  }
}

if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
module.exports = { createCheckpoint, markCheckpoint, restoreCheckpoint, safeProjectPath };
