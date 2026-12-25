# Marjin repair pass report

Date: 2026-12-23

## Completed source changes

### Voice and speech

- Normal speech requests now use the engine selected in Settings (`elevenlabs` or `kokoro`) rather than always routing through ElevenLabs.
- Assistant replies can be spoken when the new opt-in **Speak assistant responses** setting is enabled. It is disabled by default.
- Kokoro now shares an in-progress model initialization, resets failed initialization state, snapshots cancellation state before model loading, and returns a WAV buffer for the UI instead of an unmanaged temporary-file path.
- ElevenLabs now sends `output_format` as a query parameter, validates response failures, supports cancellation, and keeps controller cleanup scoped to the request that created it.
- Added a non-synthesis ElevenLabs credential check against `GET /v1/models`; this checks authentication without generating billable speech.

### OpenRouter and providers

- OpenRouter connection testing now authenticates against `GET /api/v1/key` before loading its model catalogue.
- Model catalogue parsing ignores malformed entries and retains capability metadata for models that expose tool and image support.
- Provider requests now have a bounded timeout and preserve HTTP status/code details in failures.

### Google account and settings sync

- Replaced embedded-browser login with the system browser and a loopback callback on a dynamically allocated local port.
- Added OAuth state verification and PKCE S256. The Desktop client ID is read from local `.env` as `GOOGLE_CLIENT_ID`; no client secret is embedded.
- Access and refresh tokens are encrypted using Electron `safeStorage`.
- Added refresh-token renewal and HTTP 401 retry handling.
- Added Google Drive `appDataFolder` storage for a strict allowlist of settings. API keys, OAuth tokens, local endpoints/paths, Live Mode and computer-control permissions are excluded.
- Settings changes trigger debounced automatic sync. A local dirty marker prevents a remote timestamp from overwriting an unsent local edit; sync metadata is scoped to the Google account.
- Added sign-out IPC, local token removal, cancellation of queued sync, and best-effort token revocation.
- Added settings-form refresh when cloud settings are downloaded to an open Settings window.

### Safety and key storage

- Added main-process authorization helpers for trusted renderer windows and the live Computer Control setting.
- Re-checks Computer Control immediately before an action executes, including after any confirmation dialog. AI screenshots also pass the Live Mode capture gate.
- Made the Live Mode service importable in standalone tests without Electron installed, while retaining Electron's display API at runtime.
- Added recursive scrubbing of secret-like fields from persisted and renderer-facing settings data.
- Preserved the existing key-entry behavior: the key input clears after saving; the secret remains in an encrypted `safeStorage` file and only a `keyConfigured` boolean is sent to the renderer.

## Validation performed in this environment

- `node --check` passed for all 39 JavaScript/CJS/MJS files.
- `npm run test:integrations` passed:
  - Kokoro engine fixtures (shared initialization, voice/speed, WAV buffer, cancellation).
  - ElevenLabs request fixtures (query parameters, body, binary audio, cancellation).
  - Google Drive settings fixtures (allowlist, safe merge, read/create/update, HTTP error metadata).
  - OpenRouter authentication and catalogue fixtures.
  - ElevenLabs API-key authentication fixture.
  - IPC authorization fixtures.
  - Recursive settings-secret sanitization fixtures.
  - Computer-control/Live Mode smoke checks.
  - Provider tool-adapter fixtures.
  - Execution-safety fixtures.
  - Gemini interaction fixtures.

## Not live-verified

This source-only environment does not contain the app's installed `node_modules`, a configured Google OAuth client, or the user's API credentials. It is also not a Windows desktop session with actual audio devices and display capture. Therefore the following still require testing on the user's Windows machine:

- Launching Marjin with `npm install` completed.
- Real Kokoro model download/cache and playback through the Windows audio device.
- Real ElevenLabs key validation and audio playback.
- OpenRouter with the user's key and selected models.
- Google OAuth consent, Drive API authorization, sync between two real devices, refresh and sign-out.
- Native screenshot capture, Windows mouse/keyboard execution, and emergency-stop behavior.

No real API keys, OAuth secrets, tokens, or user settings were included in the source changes or validation fixtures.

---

## Construction pass — 2026-12-25

### Implemented in this source tree

- ElevenLabs voice audition now forwards the selected `voiceId` from the settings UI into synthesis rather than silently auditioning the saved default. The synthesis engine rejects empty or non-audio responses before returning bytes.
- Codex now uses the official Codex CLI as a brain and returns structured `computer_action` requests into Marjin's existing validated action loop. Requests run in the CLI's read-only sandbox with approval prompts disabled; actual computer actions still pass through Marjin's own validation, authorization, confirmation, and Live Mode checks.
- Codex screenshots are passed as temporary image files using the CLI's documented `--image` option and deleted after the request. Screenshot access remains blocked when Live Mode is off.
- Codex status is cached briefly to avoid launching two CLI processes on every task. The status UI can force a fresh check. The Connect button now launches the CLI's browser-based sign-in flow in a separate Windows terminal instead of trying to run an interactive login in a hidden pipe.
- The floating mascot is no longer collapsed or hidden when the pill expands or while a computer tool is running.
- Added flame, blue orb, Gemini gradient, and custom avatar choices. Custom PNG/JPG/SVG/WEBP and looping MP4 media are imported into the app's user-data directory with file-size/type checks. Custom media appears both above the pill and in the response header.
- Added concise, friendly, professional, none, and custom personality settings. These are layered on top of Marjin's base computer-control and safety instructions; they do not replace those instructions.
- Added a brief, click-through bottom-corner vignette window when the shortcut opens Marjin.
- Voice engine inspection is lazy-loaded when the Voice & Speech settings page is opened, rather than hashing local models during every settings-window startup.
- Fixed a Codex child-process stdin `EPIPE` edge case that could otherwise crash the host when a CLI subcommand exits before reading stdin.

### Validation performed

- JavaScript syntax sweep: passed.
- `npm run test:integrations`: passed, including voice fixtures, Kokoro and Linnet installer fixtures, Codex bridge fixture, provider adapters, IPC authorization, execution safety, and Gemini interactions.
- Codex bridge fixtures cover structured computer actions and screenshot attachment argument handling.
- ElevenLabs fixture covers selected voice ID routing and binary audio response validation.

### Not verified in this build environment

- Actual ElevenLabs playback through a physical Windows audio device; the renderer's HTML audio playback path is exercised by the app but cannot be physically auditioned in this environment.
- Windows Codex CLI browser sign-in and live account entitlement; the bridge is fixture-tested, but a real signed-in Codex account is not available here.
- Linnet Rust compilation and the Windows x64 sidecar binary. This environment has neither `cargo` nor `rustc` installed.
- Windows Electron packaging / NSIS installer generation. This environment is not a Windows build host and does not have the installed Electron build dependencies.

The previous installer is intentionally not modified or reused. Build the Windows release on a Windows machine with the Rust stable toolchain and C++ Build Tools installed, then run `npm ci` and `npm run dist`.
