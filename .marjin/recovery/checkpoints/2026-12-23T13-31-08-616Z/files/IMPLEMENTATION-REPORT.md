# Marjin follow-up implementation report

Date: 2026-12-23

## Source baseline

- Retrieved `Marjin-repaired-source.zip` from the user's ChatGPT Library.
- Extracted a separate working copy; the original Library archive was not modified.
- Baseline archive: 72 files, 1,797,739 bytes.
- Original integration suite passed before edits.

## Implemented

### OpenRouter

- Parse provider errors returned with HTTP 200 at the top level and inside `choices[0].error`.
- Preserve typed `error_type`, provider code, HTTP status, and generation ID in surfaced diagnostics.
- Reject empty completions rather than rendering a blank answer.
- Check the selected model's advertised tool and image capabilities before sending Marjin computer-control tools or screenshot input.
- Surface connection/catalogue errors in the OpenRouter settings panel.

### Kokoro 82M

- Replace the invalid repository-root model URL with an explicit multi-asset installer.
- Download the quantized ONNX model, tokenizer/configuration, and all 55 published voice packs.
- Store assets under `%LOCALAPPDATA%\\Marjin\\Models\\kokoro-82m`.
- Use atomic downloads, expected-size checks, resumable per-file installation, and a complete-installation status.
- Point the desktop app's Kokoro engine at the local model directory; missing local assets produce a clear install instruction rather than an implicit network fetch.
- Add engine/voice selection, install progress, status, and test coverage.

### Linnet EN 35M

- Add a checksum-verified installer for the VoxRT `linnet-en-35m` v2 fp16 weights, SentencePiece tokenizer, `linnet-en-m1`, `linnet-en-f1`, `LICENSE`, and `NOTICE`.
- Add a persistent Rust sidecar using VoxRT LinnetTTS v0.4.0. It loads the model once and caches prepared voice latents; requests use a JSON-lines protocol.
- Add a Node engine wrapper and model status/install controls.
- Add a three-engine selector. Linnet remains disabled until its assets verify and the Windows sidecar exists.
- The current renderer path returns completed WAV buffers; progressive audio playback is not yet connected even though the Rust runtime synthesizes internally in 80 ms steps.

### Project memory and recovery

- Add `.marjin/memory` project context, decisions, and task journal.
- Add `scripts/checkpoint.cjs` with explicit file-scoped create/mark/restore commands.
- Restore verifies post-task hashes and refuses to overwrite files that changed after the checkpoint was marked.

## Validation

- `node --check` passed for all JavaScript, CommonJS, and MJS files.
- `npm run test:integrations` passed all 14 integration groups.
- New tests cover OpenRouter HTTP-200/choice/HTTP-status errors, Kokoro asset installation state, Linnet SHA-256/tamper checks, Linnet sidecar protocol, and checkpoint safety.

## Not validated in this environment

- Rust sidecar compilation: Cargo/Rust stable is not installed in this execution environment.
- Actual Linnet model loading and Windows x64 sidecar execution.
- Actual Kokoro download/local model initialization through `kokoro-js` and Windows audio playback.
- Electron desktop launch, packaged Windows installer, audio devices, and live OpenRouter inference using the user's account/model.

These are explicit Windows validation gates; no live provider or audio success is claimed.
