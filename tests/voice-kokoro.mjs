import { KokoroTTS } from "kokoro-js";
import fs from "node:fs";
import path from "node:path";

const output = path.join(process.cwd(), "voice-auditions");
fs.mkdirSync(output, { recursive: true });
const tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", { dtype: "q8", device: "cpu" });
const sentence = "Good evening. I am Marjin, your personal assistant. How may I help you?";
for (const voice of ["bm_george", "bm_daniel"]) {
  const audio = await tts.generate(sentence, { voice, speed: 0.95 });
  const file = path.join(output, `${voice}.wav`);
  audio.save(file);
  if (!fs.statSync(file).size) throw new Error(`${voice} produced an empty file`);
  console.log(`${voice}: PASS (${fs.statSync(file).size} bytes)`);
}
