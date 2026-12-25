# Marjin project context

## Product and architecture
- Windows desktop assistant built with Electron 45; retain Electron main/preload separation, context isolation, disabled renderer Node integration, narrow allowlisted IPC, and independent provider/UI modules.
- Keep the Rust/native component separate from the Electron renderer. Do not migrate frameworks or rewrite working subsystems without a demonstrated need.
- API keys remain encrypted with Electron safeStorage; renderer receives configuration booleans, never secret values. Preserve the intentional behavior where key inputs clear after saving.
- Exactly one AI brain is active at a time. Preserve validated Windows actions, session binding, emergency stop `Shift+Esc`, and Live Mode screenshot authorization.

## Non-regression requirements from the two latest development prompts
- Live Mode ON is explicit permission for task-needed screenshots; OFF blocks capture and transmission. This is not continuous surveillance.
- Preserve the existing floating response pill, its response interactions/layout, the `Ai:` prefix, concise default response style, Live Mode timeline, mascot choices, and existing visual identity.
- Screenshots must remain behind the Live Mode authorization boundary; no screenshot route may bypass it.
- Preserve actual Windows execution through the existing validated action layer; never introduce unrestricted shell execution.
- Keep provider authentication, OAuth refresh/sign-out, encrypted persistence, and computer-control confirmations intact.
- The workflow previously requested a read-only audit first, followed by a separately authorized implementation and testing pass. Do not treat old audit text as permission to overwrite unrelated user changes.

## Current development objectives
1. Diagnose and fix OpenRouter generation errors, including HTTP-200 error envelopes and model capability mismatch.
2. Implement a genuine Kokoro 82M local installation workflow: explicit download, integrity/ready checks, local model loading, offline operation after install.
3. Add VoxRT Linnet EN 35M using its Rust runtime, with `linnet-en-m1` and `linnet-en-f1`, persistent loaded model/voice, and low-latency streaming.
4. Offer user-selectable ElevenLabs, Kokoro, and Linnet engines without silently changing the selected engine.
5. Add compact project memory, task journal, checkpoints, and safe task-scoped recovery.
6. Preserve and improve the current UI rather than replacing its identity wholesale.

## Current working revision status (2026-12-23)
- OpenRouter now inspects HTTP error metadata and HTTP-200 error envelopes, reports generation IDs/provider codes, and checks tool/vision capability before sending custom tool or screenshot requests.
- Kokoro installer now downloads the quantized 82M ONNX model, tokenizer/configuration, and all 55 published voice assets into the Marjin local model directory. The local engine path rejects missing files instead of silently downloading at inference time.
- Linnet v2 model installer downloads fp16 weights, tokenizer, two built-in voices, LICENSE and NOTICE; verifies the official SHA256SUMS manifest. A persistent Rust sidecar and Node engine wrapper have been added. Build and real Windows inference are not yet validated in this environment.
- Voice settings now expose ElevenLabs, Kokoro, and Linnet; Linnet remains unavailable in the selector until both its model assets and Rust sidecar are present.
- Project memory and checkpoint tooling are included. Checkpoint restore is task-scoped and refuses to overwrite files changed after the task was marked complete.

## Working copy safety
- Source archive was extracted into a separate working directory. The original archive and Library item are not modified.
- A pre-change copy is stored alongside the working directory as `Marjin-prechange-checkpoint`.
- No destructive Git reset or blanket overwrite is permitted. Restore only files changed by the current task.
