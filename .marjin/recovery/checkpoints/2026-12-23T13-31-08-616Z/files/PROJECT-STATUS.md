# Marjin 1.0 project status

## Architecture

- **Desktop shell:** Electron 45, CommonJS entry point in `main.cjs`.
- **Windows:** a hidden transparent floating overlay and a normal settings window.
- **Renderer security:** `contextIsolation: true`, `nodeIntegration: false`, and a narrow allowlisted preload bridge.
- **Persistence:** JSON settings in Electron user data. Provider keys and Google OAuth tokens use Electron `safeStorage`. Supported preferences synchronize to Google Drive `appDataFolder` when the user connects an account.
- **Packaging:** NSIS installer `Marjin-Setup-1.0.0.exe`.

## Architecture decision

Electron is retained. The existing Electron shell already provides the tested tray, floating pill, secure IPC, OAuth boundary, and settings persistence. The Rust/native files do not provide a tested WPF/WinUI control runtime, and migrating would risk breaking those working features. Native Windows behavior is exposed through a narrow Electron main-process boundary with fixed PowerShell P/Invoke snippets and strict action validation; arbitrary shell execution is not exposed.

## 1.0 additions

- Central action policy, confirmation policy, Windows input executor, and authorized screenshot service.
- Live Mode is enforced in the main process and cancels the capture boundary when disabled. Capture retention is six hours.
- Codex CLI detection, internal Gemini model selection, Claude computer-use schema, OpenRouter catalogue, Ollama download progress/resource warnings, and ElevenLabs streaming TTS.
- Gemini now uses the official Interactions REST API (`v1beta/interactions`) with `store:false`, multimodal input, typed function calls, stateless history, and `gemini-3.5-flash-lite` as the centralized preferred model.
- `ActiveAgentManager` enforces exactly one active AI brain, cancels tasks during switches, and binds computer-control actions to the current execution session.
- `ProviderToolAdapter` and the bounded agent runtime now complete native provider tool-call cycles for Gemini, Claude, OpenRouter, and Ollama. Legacy `MARJIN_ACTION:` text is never executed.
- The fixed Windows executor now verifies foreground focus, reports actual native results, supports active-window/list-windows/double-click, default-browser URL opening, validated key chords, cancellation, and duplicate/stale-session blocking.
- Settings are organized by Codex, Gemini, Claude, OpenRouter, Ollama, ElevenLabs, Computer Control, Live Mode, and Google account/settings sync sections.
- Google account sign-in uses a system-browser loopback redirect, PKCE, random state validation, refresh-token persistence, and Drive `appDataFolder` for allowlisted settings only.
- The supplied `GUI-References/official icon 2.png` is used for the app windows, tray, taskbar, shortcuts, installer, and uninstaller branding.

## Validation status

- JavaScript syntax checks pass for the main process, provider service, control services, agent runtime, voice engine, preload, and renderers.
- Gemini fixture tests pass for model selection, API shape, invalid-key/model handling, image Live Mode gating, tool calls, fallback, and multi-step execution. A live text request with the configured key passed using `gemini-3.5-flash-lite`.
- Real Windows action test passed for Notepad launch/type/save/file verification, Calculator launch, window listing/focus, active-window query, and YouTube default-browser opening. Live Gemini native tool execution and Live Mode screenshot tool execution also passed.
- Provider success tests remain credential-dependent; unavailable paths return explicit errors.
- OpenRouter's connection test validates the supplied key against `/api/v1/key` before loading the public model catalogue.
- Kokoro and ElevenLabs fixture tests cover synthesis setup, output parameters, initialization reuse, and cancellation. Live audio-device playback still requires Windows validation.
- Google Drive sync fixtures verify safe-field allowlisting, remote merge, and Drive create/update requests. Live OAuth and Drive permissions still require a configured Google OAuth Desktop client.
- Whisper.cpp microphone transcription remains incomplete until a native Windows Whisper.cpp binary is supplied.
- No code-signing certificate is included.


## 2026-12-23 follow-up implementation

- OpenRouter now surfaces HTTP-200 error envelopes, choice-level provider errors, typed provider metadata and generation IDs. Tool and vision capability are checked before custom tool/screenshot requests.
- Kokoro now has an explicit local installer for the quantized 82M ONNX model, tokenizer/configuration, and all 55 published voice packs. The app's Kokoro engine is pointed at the installed local directory.
- Linnet EN 35M v2 now has a checksum-verified asset installer, persistent Rust sidecar source, Node wrapper, and selectable male/female voices. The selector is gated until the model and compiled sidecar are available.
- Project memory and safe task-scoped checkpoint tooling are included.
- All JavaScript syntax checks and 14 integration groups pass. Rust compilation, Windows packaging, actual model loading, and device playback remain to be validated on Windows.
