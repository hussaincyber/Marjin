const DEFAULT_VOICE_ID = "EXAVITQu4vr4xnSDxMaL";
const DEFAULT_MODEL_ID = "eleven_multilingual_v2";
const DEFAULT_OUTPUT_FORMAT = "mp3_44100_128";

async function elevenLabsError(response, fallback) {
  let body = {};
  try { body = await response.json(); } catch {}
  const detail = body?.detail?.message || body?.detail || body?.message;
  return new Error(detail ? `${fallback}: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : `${fallback} (HTTP ${response.status})`);
}

class ElevenLabsEngine {
  constructor({ apiKey, voiceId = DEFAULT_VOICE_ID, modelId = DEFAULT_MODEL_ID, speed = 1 } = {}) {
    this.apiKey = apiKey;
    this.voiceId = String(voiceId || DEFAULT_VOICE_ID);
    this.modelId = String(modelId || DEFAULT_MODEL_ID);
    this.speed = speed;
    this.controller = null;
  }

  async listVoices() {
    if (!this.apiKey) throw new Error("ElevenLabs API key is not configured");
    const response = await fetch("https://api.elevenlabs.io/v1/voices", {
      headers: { "xi-api-key": this.apiKey },
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw await elevenLabsError(response, "ElevenLabs voice lookup failed");
    const body = await response.json();
    return (body.voices || []).map((voice) => ({
      id: voice.voice_id,
      name: voice.name,
      previewUrl: voice.preview_url || "",
    }));
  }

  async synthesize(text, overrides = {}) {
    if (!this.apiKey) throw new Error("ElevenLabs API key is not configured");
    const value = String(text || "").trim();
    if (!value || value.length > 5000) throw new Error("Speech text must contain between 1 and 5,000 characters");

    this.stop();
    const controller = new AbortController();
    this.controller = controller;
    const voiceId = overrides.voiceId || this.voiceId;
    const outputFormat = overrides.outputFormat || DEFAULT_OUTPUT_FORMAT;
    const url = new URL(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}/stream`);
    url.searchParams.set("output_format", outputFormat);

    try {
      const response = await fetch(url.toString(), {
        method: "POST",
        headers: { "Content-Type": "application/json", "xi-api-key": this.apiKey, Accept: "audio/mpeg" },
        body: JSON.stringify({
          text: value,
          model_id: overrides.modelId || this.modelId,
          voice_settings: {
            stability: 0.48,
            similarity_boost: 0.78,
            speed: Math.max(0.7, Math.min(1.2, Number(overrides.speed ?? this.speed))),
          },
        }),
        signal: controller.signal,
      });
      if (!response.ok) throw await elevenLabsError(response, "ElevenLabs synthesis failed");
      const contentType = response.headers.get("content-type") || "";
      if (!contentType.toLowerCase().includes("audio")) {
        const detail = await response.text().catch(() => "");
        throw new Error(`ElevenLabs returned a non-audio response${detail ? `: ${detail.slice(0, 240)}` : ` (${contentType || "unknown content type"})`}`);
      }
      const audio = Buffer.from(await response.arrayBuffer());
      if (!audio.length) throw new Error("ElevenLabs returned an empty audio response");
      return audio;
    } finally {
      if (this.controller === controller) this.controller = null;
    }
  }

  stop() {
    this.controller?.abort();
    this.controller = null;
  }
}

module.exports = { ElevenLabsEngine, DEFAULT_VOICE_ID, DEFAULT_MODEL_ID, DEFAULT_OUTPUT_FORMAT };
