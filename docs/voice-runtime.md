# Marjin local voice runtime

The voice layer is provider-independent. `ISpeechToTextEngine` and `ITextToSpeechEngine` are the engine contracts.

## TTS engines

- **ElevenLabs**: cloud streaming synthesis, interruptible through an `AbortController`; API credentials remain encrypted in Electron `safeStorage`.
- **Kokoro 82M**: local ONNX inference through `kokoro-js`, CPU runtime, explicit model installer, the published 55 voice packs, and a per-user model directory under `%LOCALAPPDATA%\\Marjin\\Models\\kokoro-82m`. The installer downloads the quantized ONNX graph plus tokenizer/configuration and voice assets, writes each asset atomically, checks the expected file sizes, and reports Ready only when the complete asset set is present. Main-process inference points to the local directory rather than relying on an implicit Hub download.
- **Linnet EN 35M**: VoxRT `linnet-en-35m` v2, fp16 Rust runtime, SentencePiece tokenizer, and the built-in `linnet-en-m1` / `linnet-en-f1` voices. Model, tokenizer, voices, `LICENSE`, and `NOTICE` are installed under `%LOCALAPPDATA%\\Marjin\\Models\\linnet-en-35m`; the official `SHA256SUMS` manifest is used to verify the installed assets. A persistent Rust sidecar loads the model once, caches prepared voice latents, and consumes requests over a JSON-lines stdin/stdout protocol. The runtime generates 80 ms audio chunks internally; the current renderer contract assembles each utterance into a WAV buffer before playback, so progressive playback is not yet exposed in the UI.

## Building the Linnet Windows sidecar

Install the Rust stable toolchain and the Windows C++ build tools, then run:

```powershell
npm run build:linnet
```

The command builds `native/linnet-sidecar` in release mode. `npm run dist` builds the sidecar before Electron Builder packages it into `resources/linnet/`. Source-only development builds without the sidecar keep the Linnet engine unavailable rather than silently switching to another TTS provider.

## Kokoro assets

Source: `onnx-community/Kokoro-82M-v1.0-ONNX` (Apache-2.0). Marjin downloads `config.json`, `tokenizer.json`, `tokenizer_config.json`, `onnx/model_quantized.onnx`, and all published `.bin` voice packs. Model installation is explicit and user-initiated; speech synthesis after installation is local.

## STT

- Whisper.cpp adapter uses a locally installed `whisper-cli` executable and `ggml-base.en.bin`.
- Whisper.cpp still requires a native Windows binary before final STT integration.

## Validation

- Kokoro engine fixtures cover shared initialization, voice/speed settings, WAV output, cancellation, and local-only missing-model rejection.
- Kokoro installer fixtures cover the required asset manifest, voice catalogue, completeness checks, and atomic download behavior.
- Linnet installer fixtures cover the v2 asset manifest, both built-in voices, SHA-256 validation, and tamper detection.
- Linnet engine fixtures cover persistent sidecar startup, JSON-lines synthesis, audio buffers, and cancellation guards using a fixture process.
- Actual Linnet Rust compilation, model loading, audio playback, and Windows x64 packaging still require validation on a Windows machine with Rust/C++ build tools.
- Actual Kokoro model loading and Windows audio-device playback still require validation on a Windows installation with model assets downloaded.
