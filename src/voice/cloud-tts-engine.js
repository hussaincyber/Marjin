const DEFAULTS = {
  cartesia: { endpoint: 'https://api.cartesia.ai/tts/bytes', voiceId: 'f786b574-daa5-4673-aa0c-cbe3e8534c02', model: 'sonic-3.6' },
  speechify: { endpoint: 'https://api.speechify.ai/v1/audio/stream', voiceId: 'geffen_32', model: 'simba-3.5' },
};

async function readError(response, provider) {
  let detail = '';
  try { const body = await response.json(); detail = body?.detail || body?.message || body?.error?.message || JSON.stringify(body); }
  catch { detail = (await response.text().catch(() => '')).slice(0, 400); }
  const error = new Error(`${provider} TTS failed (HTTP ${response.status})${detail ? `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
  error.status = response.status;
  return error;
}

class CloudTTSEngine {
  constructor(provider, { apiKey, voiceId, modelId } = {}) {
    if (!['cartesia', 'speechify'].includes(provider)) throw new Error('Unsupported cloud TTS provider');
    this.provider = provider;
    this.apiKey = apiKey || '';
    this.voiceId = voiceId || DEFAULTS[provider].voiceId;
    this.modelId = modelId || DEFAULTS[provider].model;
    this.controller = null;
  }
  async synthesize(text, overrides = {}) {
    const input = String(text || '').trim();
    const max = this.provider === 'speechify' ? 20000 : 5000;
    if (!this.apiKey) throw new Error(`${this.provider} API key is not configured`);
    if (!input || input.length > max) throw new Error(`Speech text must contain between 1 and ${max} characters`);
    this.stop();
    const controller = new AbortController();
    this.controller = controller;
    try {
      let response;
      if (this.provider === 'speechify') {
        response = await fetch('https://api.speechify.ai/v1/audio/stream', {
          method: 'POST',
          headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
          body: JSON.stringify({ input, voice_id: overrides.voiceId || this.voiceId, model: overrides.modelId || this.modelId }),
          signal: controller.signal,
        });
        if (!response.ok) throw await readError(response, 'Speechify');
        const type = response.headers.get('content-type') || '';
        if (type.includes('json')) {
          const body = await response.json();
          if (!body.audio_data) throw new Error('Speechify returned no audio data');
          return Buffer.from(body.audio_data, 'base64');
        }
        const audio = Buffer.from(await response.arrayBuffer());
        if (!audio.length) throw new Error('Speechify returned empty audio');
        return audio;
      }
      response = await fetch('https://api.cartesia.ai/tts/bytes', {
        method: 'POST',
        headers: {
          'X-API-Key': this.apiKey,
          'Cartesia-Version': '2026-08-14',
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          model_id: overrides.modelId || this.modelId,
          transcript: input,
          voice: { mode: 'id', id: overrides.voiceId || this.voiceId },
          output_format: { container: 'mp3', sample_rate: 44100 },
        }),
        signal: controller.signal,
      });
      if (!response.ok) throw await readError(response, 'Cartesia');
      const audio = Buffer.from(await response.arrayBuffer());
      if (!audio.length) throw new Error('Cartesia returned empty audio');
      return audio;
    } finally { if (this.controller === controller) this.controller = null; }
  }
  stop() { this.controller?.abort(); this.controller = null; }
  async dispose() { this.stop(); }
}

module.exports = { CloudTTSEngine, CLOUD_TTS_DEFAULTS: DEFAULTS };
