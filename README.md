# Marjin

Marjin is a Windows desktop assistant with a floating pill, tray presence, validated computer control, strict Live Mode screenshots, configurable AI providers, local Ollama support, and ElevenLabs streaming voice output. The runnable application is Electron; the Rust files are retained as historical backend planning material.

## Prerequisites

- Windows 10 or Windows 11
- Node.js 20 or newer
- npm
- Optional: Ollama for local models
- Optional: Gemini, Anthropic, OpenRouter, DeepSeek, or ElevenLabs API keys
- Optional: a Google OAuth Desktop app client ID for account sign-in and settings sync
- Optional: the official Codex CLI for Codex/ChatGPT authentication

## Install and run

```powershell
npm install
npm run dev
```

Marjin starts in the tray. Press **Ctrl + Space** to open the floating pill.

## Build the Windows installer

Install the Rust stable toolchain and Windows C++ build tools for the Linnet runtime, then build/package:

```powershell
npm run build:linnet
npm run dist
```

`npm run dist` builds the Linnet sidecar before Electron Builder packages it. The output is `dist\Marjin-Setup-1.0.0.exe`, an unsigned NSIS installer unless a Windows code-signing certificate is configured. It creates Start Menu/Desktop shortcuts and preserves user settings on uninstall.

Create the complete source archive with:

```powershell
npm run release:source
```

The archive excludes `.env`, `Jarvis Key.env`, `node_modules`, `dist`, release binaries, and model weights.

## Provider setup

Open **Settings**:

- **Codex:** Marjin detects the official Codex CLI and never asks for a password or browser cookie. The non-interactive command places the global approval option before `exec` for compatibility with current Codex CLI argument parsing.
- **Gemini:** paste a Gemini API key and test it. Marjin uses the official Interactions REST API with `store:false`, selects `gemini-3.5-flash-lite` internally, and has no user-facing Gemini model picker. Capability-aware fallbacks are used only when verified by the model catalogue.
- **Claude / OpenRouter / DeepSeek:** configure separate API keys and test connections. OpenRouter refreshes its searchable live model catalogue. Claude and OpenRouter use native provider tool calls when computer control is enabled; DeepSeek uses the same OpenAI-compatible bridge where the selected model supports tools.
- **Ollama:** discover installed models from `/api/tags`; use the download action for the official installer. Large-model memory warnings are shown.
- **ElevenLabs:** save a key and use interruptible cloud voice.
- **Kokoro 82M:** install the local quantized ONNX model and voice packs once from Settings → Voice & Speech; synthesis then runs offline. Choose from the installed Kokoro voices.
- **Linnet EN 35M:** install the fp16 weights and built-in male/female voices from Settings → Voice & Speech. Linnet runs through a persistent Rust sidecar and stays selectable only when both its model files and compiled runtime are available.

API keys are encrypted with Electron's Windows `safeStorage` and are not returned to renderer code, written to settings JSON, or logged. Google account OAuth is independent from Gemini API authentication. Marjin uses the system browser, a loopback callback with PKCE, and an encrypted device-local refresh token. When connected, supported preferences sync to the private Google Drive `appDataFolder` after changes. API keys, OAuth tokens, local paths, Live Mode state, and computer-control permissions are never synchronized.

For Google sync, create an OAuth client with application type **Desktop app**, enable the Google Drive API, and put its client ID in `.env` as `GOOGLE_CLIENT_ID`. Marjin requests `openid`, `email`, `profile`, and `https://www.googleapis.com/auth/drive.appdata`. A client secret is not used by the desktop PKCE flow.

Marjin has exactly one active AI brain. Other providers may remain connected, but switching the Active AI brain requires confirmation, cancels the prior task, and prevents concurrent agent loops.

## Computer control and Live Mode

Computer actions use native provider tool calls through `ProviderToolAdapter`, then a bounded main-process loop validates and executes each call. Mouse, keyboard, window, URL, screenshot, and application-launch actions are allowlisted; sensitive work requires an **Allow once** confirmation. There is no unrestricted shell tool, and legacy `MARJIN_ACTION:` text is rejected rather than executed.

The Windows executor verifies foreground-window changes, returns native execution results, supports cancellation, and opens `open_url` through the default browser rather than guessing an installed browser executable. Tool payloads and results stay in the main process; the pill renders only final `Ai:` text and sanitized activity.

Live Mode is a hard screenshot boundary. When it is off, every capture request fails before a capture is attempted. When enabled, captures require a reason and are visible in the pill notch. Capture files are removed after six hours.

## Persistence and validation notes

Settings are saved in `%APPDATA%\Marjin\settings.json`. Theme, colors, provider selection, computer-control policy, Live Mode, voice choice, and notification preferences persist across launches.

- The installer and provider success paths must be tested on Windows with the relevant credentials. Marjin does not claim a live provider success without credentials.
- Settings synchronization is automatic after a short debounce. Local changes are marked dirty so they are not overwritten by a newer cloud timestamp; clean devices pull newer cloud settings, and a first sign-in pulls an existing cloud document or uploads local preferences if none exists. Sync metadata is isolated per Google account.
- Kokoro's explicit installer stores the quantized ONNX model, tokenizer/configuration, and published voice packs under `%LOCALAPPDATA%\Marjin\Models\kokoro-82m`; the application loads from that local directory.
- Linnet stores its fp16 weights, tokenizer, two built-in voices, and Apache-2.0 notices under `%LOCALAPPDATA%\Marjin\Models\linnet-en-35m`. Its model files are checked against the upstream `SHA256SUMS` file. The Windows x64 Rust sidecar is built during packaging.
- Project memory lives in `.marjin\memory`. For task-scoped recovery, create a checkpoint before editing, mark it after successful tests, and restore only if no file has changed since the checkpoint was marked:

  ```powershell
  node scripts/checkpoint.cjs create --files src\file.js,tests\file.mjs --reason "Task name"
  node scripts/checkpoint.cjs mark <checkpoint-id>
  node scripts/checkpoint.cjs restore <checkpoint-id>
  ```
- Whisper.cpp still needs a native Windows Whisper.cpp executable before microphone transcription can be enabled.
- The Windows executable is not code signed. A Windows GitHub Actions workflow is included at `.github/workflows/windows-release.yml`; it builds the Linnet Rust sidecar, runs integration tests, packages the NSIS installer, and uploads a combined installer/source release artifact. Run it with **Actions → Windows release → Run workflow**, or push a `v*` tag.

## Codex computer control (MCP)

Marjin includes a local MCP server that exposes its existing Windows computer-control tools to Codex CLI. It does not duplicate the automation engine or provide arbitrary shell access. The bridge is hosted by Marjin, binds only to `127.0.0.1`, and uses a random per-launch bearer token.

1. Start Marjin.
2. In Marjin settings, enable **Computer Control**. Enable **Live Mode** as well if Codex needs screenshots; ordinary mouse and keyboard actions use the Computer Control permission.
3. From the source folder, run `node scripts/install-codex-mcp.cjs`. If Marjin uses a custom Electron user-data directory, pass it with `--user-data "FULL\PATH\TO\USERDATA"`.
4. Restart Codex, then run `codex mcp list` or `/mcp`. The server is named `marjin`.
5. Ask Codex to use `marjin_screenshot` or another `marjin_*` tool to verify desktop access.

Marjin must remain open while Codex uses the tools. If Marjin is restarted, restart the Codex session so the MCP process reads the new per-launch bridge credentials. The server requires no extra npm dependency.

See [the MCP integration notes](docs/mcp-computer-control.md) for the tool list and security boundary.
