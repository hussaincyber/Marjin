const fs = require("node:fs");
const path = require("node:path");

const MAX_TURNS = 3;
const MAX_CHARS = 12000;

class ConversationMemory {
  constructor(filePath, { encrypt = null, decrypt = null } = {}) {
    this.filePath = filePath;
    this.encrypt = encrypt;
    this.decrypt = decrypt;
    this.turns = [];
    this.load();
  }

  load() {
    try {
      let raw = fs.readFileSync(this.filePath, "utf8");
      if (raw.startsWith("MARJIN-MEMORY-ENC:v1:")) {
        if (typeof this.decrypt !== "function") return;
        raw = this.decrypt(Buffer.from(raw.slice("MARJIN-MEMORY-ENC:v1:".length), "base64"));
      }
      const parsed = JSON.parse(raw);
      this.turns = Array.isArray(parsed.turns) ? parsed.turns
        .filter((turn) => turn && typeof turn.user === "string" && typeof turn.assistant === "string")
        .slice(-MAX_TURNS) : [];
    } catch {
      this.turns = [];
    }
    this.trim();
  }

  trim() {
    while (this.turns.length > MAX_TURNS || this.turns.reduce((n, t) => n + t.user.length + t.assistant.length, 0) > MAX_CHARS) {
      if (!this.turns.length) break;
      this.turns.shift();
    }
  }

  history() {
    return this.turns.flatMap((turn) => [
      { role: "user", content: turn.user, past: true },
      { role: "assistant", content: turn.assistant, past: true },
    ]);
  }

  add(user, assistant, { successful = true } = {}) {
    const question = String(user || "").trim();
    const answer = String(assistant || "").trim();
    // Failed, empty, diagnostic-only, or placeholder responses are never cached.
    if (!successful || !question || !answer || /^(thinking…?|provider returned error|task failed|error)$/i.test(answer)) return false;
    this.turns.push({ user: question.slice(0, 4000), assistant: answer.slice(0, 4000), savedAt: Date.now() });
    this.trim();
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const temp = `${this.filePath}.tmp`;
      const serialized = JSON.stringify({ version: 1, turns: this.turns });
      const payload = typeof this.encrypt === "function"
        ? `MARJIN-MEMORY-ENC:v1:${this.encrypt(serialized).toString("base64")}`
        : serialized;
      fs.writeFileSync(temp, payload, { mode: 0o600 });
      fs.renameSync(temp, this.filePath);
      return true;
    } catch {
      return false;
    }
  }

  clear() {
    this.turns = [];
    try { fs.rmSync(this.filePath, { force: true }); } catch {}
  }
}

module.exports = { ConversationMemory, MAX_TURNS, MAX_CHARS };
