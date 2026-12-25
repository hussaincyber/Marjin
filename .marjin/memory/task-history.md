# Task journal

## 2026-12-23 — TTS, OpenRouter, memory/recovery
Status: implementation pass completed in the isolated working copy; Windows runtime validation remains pending.

Baseline archive: `Marjin-repaired-source.zip` (72 files; 1,797,739 bytes).
Baseline integration suite: all 10 original groups passed before modifications.

Implemented in this pass:
- OpenRouter HTTP-200 and HTTP-status error-envelope parsing, typed metadata and generation IDs in diagnostics, and preflight tool/vision capability checks.
- OpenRouter tests for top-level HTTP-200 errors, choice-level errors, HTTP 402 diagnostics, and unsupported tool models.
- Kokoro 82M local asset installer with quantized ONNX model, tokenizer/config, all 55 published voices, atomic downloads, and completeness checks.
- Kokoro inference now uses the installed local directory when invoked by the desktop app.
- Linnet EN 35M v2 asset installer with official SHA-256 verification, male/female voice assets, license/notice files, persistent Rust sidecar source, and Node process wrapper.
- Three-engine settings selector and model installation/status UI. Linnet remains gated until the Rust sidecar is built and model files verify.
- Project memory files and task-scoped checkpoint create/mark/restore tooling. Restore refuses to overwrite files changed after checkpoint completion.

Validation completed:
- All JavaScript/CJS/MJS files pass `node --check`.
- All 14 integration groups pass, including new Kokoro installer, Linnet installer/engine fixture, OpenRouter error handling, and checkpoint recovery tests.

Not validated here:
- Rust sidecar compilation (Cargo/Rust toolchain unavailable in this environment).
- Actual Linnet weights loading and Windows x64 execution.
- Actual Kokoro model download, `kokoro-js` local folder loading, and Windows audio-device playback.
- Packaged Electron launch, Windows installer build, and live OpenRouter inference with the user's API key/model.

Task checkpoint for this completed pass: `2026-12-23T13-31-08-616Z` (prepared and marked complete). It snapshots only the files modified by this implementation; restore refuses to overwrite any of them if they change afterward.
