# Marjin 1.0.0 release report

## Artifacts

- `dist/Marjin-Setup-1.0.0.exe`
- `release/Marjin-source-1.0.0.zip`

## Verification

- Electron JavaScript syntax checks: passed.
- Computer-control and Live Mode smoke test: passed (`npm run test:control`).
- Native provider tool adapter fixtures: passed (`npm run test:provider-tools`) for Claude, OpenRouter, and Ollama; Codex bridge rejection is explicit.
- Execution safety fixtures: passed (`npm run test:safety`) for invalid actions, cancellation, queued-action blocking, and stale sessions.
- Real Windows action test: passed (`npm run test:windows-actions`) for Notepad launch/type/save/verification, Calculator launch, window listing/focus, active-window query, and YouTube default-browser opening.
- Local Windows Live Mode screenshot capture: passed (`npm run test:live-capture`); the captured image was deleted locally and not transmitted during the test.
- Live Gemini native tool loop: passed for actual `open_url` execution and final text.
- Live Gemini visual tool loop: passed for authorized screenshot capture, transmission, and clean final text (`npm run test:live-gemini`).
- Gemini Interactions fixture suite: passed (`npm run test:gemini`).
- Live Gemini model listing, text, image-input, and function-call parsing: passed with `gemini-3.5-flash-lite`.
- Active-agent single-brain lock and cancellation: passed in fixtures.
- NSIS installer silent install: passed, exit code 0.
- Installed app launch smoke: passed.
- NSIS uninstaller: passed, exit code 0; isolated install directory removed.
- Source archive: final archive contains no secrets, dependencies, release binaries, or model weights.
- Installer uses the supplied `GUI-References/official icon 2.png` through the electron-builder Windows icon configuration.

## Computer-control repair findings

- **Original break:** the agent prompt instructed the model to emit `MARJIN_ACTION:` text; the runtime parsed that text, and Claude converted native tool calls back into the same text. The provider-neutral loop was therefore not a real tool-result cycle, and the pill displayed the internal payload as assistant text.
- **Existing executor:** yes. `src/control/windows-actions.js` already contained a fixed PowerShell/P/Invoke boundary, but it lacked several actions, native result verification, cancellation, and reliable foreground-focus verification.
- **Repaired components:** `ProviderToolAdapter`, bounded `agent-runtime`, `ActiveAgentManager` session checks, strict `action-policy`, cancellable Windows executor, Live Mode screenshot service, sanitized activity IPC, and final-only pill rendering.
- **Native tool adapters:** Gemini Interactions function calls; Claude native `tool_use`; OpenRouter and Ollama OpenAI-compatible `tool_calls`; Codex is explicitly unsupported for computer control because the CLI bridge has no tool interface.
- **Renderer behavior:** tool arguments, provider payloads, results, and screenshot paths stay out of the renderer. Only final text is shown with `Ai:`; activity and errors are separate.

## Current hashes

- Installer SHA-256: `25B2A3086BDC92482B85F3A7A34C36375F39B6329F6D190B51509B1EA3087E24`
- Source ZIP SHA-256 is reported with the final delivery because the report itself is included in the archive.

## Not claimed as live-verified

Gemini live tests used the configured key without logging it. Claude, OpenRouter, Ollama, ElevenLabs, Codex, Google OAuth, and Whisper.cpp remain credential/runtime dependent for live account/runtime verification. Codex cannot perform computer control through the current CLI bridge. The installer is unsigned.
