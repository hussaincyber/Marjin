import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { CloudTTSEngine } = require('../src/voice/cloud-tts-engine.js');
const originalFetch = globalThis.fetch;
try {
  globalThis.fetch = async (url, options) => {
    assert.equal(options.method, 'POST');
    if (String(url).includes('cartesia')) {
      assert.equal(options.headers['X-API-Key'], 'test-key');
      const body = JSON.parse(options.body);
      assert.equal(body.model_id, 'sonic-3.6');
      assert.equal(body.voice.mode, 'id');
      return new Response(Buffer.from('ID3-test-audio'), { status: 200, headers: { 'content-type': 'audio/mpeg' } });
    }
    assert.equal(options.headers.Authorization, 'Bearer test-key');
    const body = JSON.parse(options.body);
    assert.equal(body.voice_id, 'geffen_32');
    return new Response(Buffer.from('speechify-stream-audio'), { status: 200, headers: { 'content-type': 'audio/mpeg' } });
  };
  for (const provider of ['cartesia', 'speechify']) {
    const engine = new CloudTTSEngine(provider, { apiKey: 'test-key' });
    const audio = await engine.synthesize('Hello from Marjin.');
    assert.ok(audio.length > 0);
    await engine.dispose();
  }
  console.log('Cloud TTS fixtures passed (Cartesia + Speechify).');
} finally { globalThis.fetch = originalFetch; }
