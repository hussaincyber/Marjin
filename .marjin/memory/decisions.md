# Development decisions

- Keep Electron as the desktop shell; do not migrate to WPF/WinUI or React just for this work.
- Keep the three TTS providers independent behind a common engine contract.
- Kokoro assets must be installed as explicit files under the Marjin per-user Models directory and verified before the UI reports Ready.
- Linnet must use its Rust runtime, not a Python inference runtime; keep the model loaded across requests and stream audio chunks where practical.
- OpenRouter errors must be surfaced as actionable diagnostics, including request/generation ID and typed provider metadata when present.
- Recovery must be scoped to this agent's task and must not discard unrelated user changes.

- Kokoro uses the published quantized ONNX file plus local tokenizer/configuration and all 55 voice packs; no remote fallback is allowed in the application runtime.
- Linnet uses the VoxRT LinnetTTS v0.4.0 Rust crate in a persistent sidecar process. The model and built-in voice latents are cached in process memory; the current Electron renderer receives completed WAV buffers rather than progressive audio chunks.
- The Linnet option is enabled only after model checksum verification and sidecar availability.
