# Marjin voice providers

Marjin exposes one speech output pipeline for auditions and assistant replies. Provider API keys are stored by Electron `safeStorage`; renderer code only receives configured/not-configured flags.

## Engines

- Kokoro 82M: local/offline engine.
- Linnet EN 35M: local Rust sidecar.
- Cartesia: cloud TTS, default model `sonic-3.6`, default voice `f786b574-daa5-4673-aa0c-cbe3e8534c02`.
- Speechify: cloud TTS, default model `simba-3.5`, default voice `geffen_32`.
- ElevenLabs: cloud TTS, configured voice/model remain independent.

Cloud provider keys are saved from Settings → Voice & Speech. Cartesia and Speechify voice IDs can be changed independently and persist separately. Speechify's streaming endpoint returns MP3 bytes; Cartesia's Bytes endpoint returns MP3 bytes. Both are normalized to the existing common audio playback path and support cancellation through AbortController.

Gemini TTS is not included. Google Gemini remains available as an AI brain independently of speech synthesis.

## API references

- Cartesia: https://docs.cartesia.ai/get-started/realtime-text-to-speech-quickstart
- Speechify: https://docs.speechify.ai/build/text-to-speech-api
- ElevenLabs: https://elevenlabs.io/docs/api-reference/text-to-speech/stream

## Validation

Run `npm run test:cloud-tts` for deterministic request/response fixtures. These fixtures do not replace testing with real API keys, actual Windows speakers, or the user's provider account entitlements.
