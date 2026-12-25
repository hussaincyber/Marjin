import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import Module from "node:module";

const require = createRequire(import.meta.url);
const originalLoad = Module._load;
let initializeCount = 0;
let generated = [];

Module._load = function(request, parent, isMain) {
  if (request === "kokoro-js") {
    return {
      KokoroTTS: {
        async from_pretrained(modelId, options) {
          initializeCount += 1;
          assert.equal(modelId, "onnx-community/Kokoro-82M-v1.0-ONNX");
          assert.equal(options.device, "cpu");
          await new Promise((resolve) => setTimeout(resolve, 10));
          return {
            async generate(text, config) {
              generated.push({ text, config });
              return {
                audio: new Float32Array([0, 0.1, -0.1]),
                sampling_rate: 24000,
                save(file) { fs.writeFileSync(file, Buffer.from("RIFF-test-wav")); },
              };
            },
          };
        },
      },
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const { KokoroEngine } = require("../src/voice/kokoro-engine.js");

try {
  const engine = new KokoroEngine({ voice: "bm_george", speed: 0.95 });
  const [first, second] = await Promise.all([
    engine.generate("hello"),
    engine.generate("hello again", { voice: "bm_daniel", speed: 1.1 }),
  ]);
  assert.ok(first.audio instanceof Float32Array);
  assert.ok(second.audio instanceof Float32Array);
  assert.equal(initializeCount, 1, "Concurrent requests share one model initialization");
  assert.deepEqual(generated.map((x) => x.config.voice).sort(), ["bm_daniel", "bm_george"]);

  const buffer = await engine.synthesizeToBuffer("audition");
  assert.equal(buffer.toString(), "RIFF-test-wav");
  assert.equal(initializeCount, 1, "The loaded model is reused");

  const localOnlyEngine = new KokoroEngine({ modelPath: path.join(os.tmpdir(), "marjin-kokoro-not-installed-fixture") });
  await assert.rejects(() => localOnlyEngine.initialize(), /Kokoro is not ready: missing config.json/);

  const cancelledEngine = new KokoroEngine();
  const pending = cancelledEngine.generate("cancel while loading");
  await new Promise((resolve) => setTimeout(resolve, 2));
  await cancelledEngine.stop();
  await assert.rejects(pending, /cancelled/);

  engine.configure({ voice: "bm_daniel", speed: 1.2 });
  await engine.generate("configured");
  assert.equal(generated.at(-1).config.voice, "bm_daniel");
  assert.equal(generated.at(-1).config.speed, 1.2);

  console.log("Kokoro fixtures passed: shared initialization, voice/speed settings, WAV output, and cancellation.");
} finally {
  Module._load = originalLoad;
}
