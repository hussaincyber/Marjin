const readline = require("node:readline");
const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
process.stdout.write(`${JSON.stringify({ type: "ready", sampleRate: 24000 })}\n`);
input.on("line", (line) => {
  let request;
  try { request = JSON.parse(line); } catch { return; }
  if (request.type === "shutdown") { process.exit(0); }
  if (request.type === "synthesize") {
    setTimeout(() => process.stdout.write(`${JSON.stringify({ id: request.id, ok: true, mime: "audio/wav", audio: Buffer.from("fixture-wav").toString("base64") })}\n`), 15);
  }
});
