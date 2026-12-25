# Marjin architecture

Marjin is an Electron desktop application. The main process owns native Windows integration, secure persistence, network providers, and IPC validation. Renderers are plain HTML/CSS/JavaScript pages with no Node.js access.

## Runtime boundaries

- `main.cjs`: app lifecycle, transparent pill window, settings window, onboarding window, tray, global shortcut, notifications, secure key storage, provider calls, validated computer actions, Live Mode enforcement, and voice streaming.
- `preload.cjs`: the allowlisted renderer API. It exposes no filesystem, process, or raw Electron APIs.
- `src/frontend/pill.*`: floating assistant pill and mascot.
- `src/frontend/settings.*`: persisted customization, provider management, OpenRouter catalogue search, Ollama discovery/download progress, ElevenLabs settings, computer-control policy, and Live Mode controls.
- `src/frontend/onboarding.*`: first-launch tutorial with local completion state.
- `src/providers/gemini-config.js`: the centralized Gemini Interactions endpoint, preferred model, verified fallback models, and conservative capability metadata.
- `src/providers/provider-service.js`: Gemini Interactions REST, OpenAI, Claude, OpenRouter, DeepSeek, Ollama, and Codex CLI boundaries. API keys remain in the main process.
- `src/providers/provider-tool-adapter.js`: provider-neutral `computer_action` schema, native tool-definition conversion, response normalization, and tool-result contract.
- `src/agent/agent-runtime.js`: bounded native tool-call loop. It validates calls locally, executes only through the main-process executor, returns actual results to the provider, blocks duplicate calls, and never executes legacy action text.
- `src/agents/active-agent-manager.js`: the single authoritative active AI brain, execution lock, cancellation token, and session authorization.
- `src/control/`: allowlisted action policy, confirmation policy, fixed Windows input executor, and six-hour authorized screenshot service.
- `src/mcp/`: local MCP stdio server for Codex plus an authenticated loopback bridge hosted by the Electron main process. MCP actions reuse the same validated Windows executor and Live Mode permission boundary.
- `src/voice/`: provider-independent voice contracts, ElevenLabs streaming TTS, optional Kokoro fallback, Whisper.cpp adapter, and model manager.

## Persistence and security

Non-secret preferences are stored as JSON under Electron's `userData` directory. Provider API keys and Google OAuth tokens are encrypted with Electron `safeStorage` and stored separately. Renderer code receives only `keyConfigured` booleans and connection results, never the key value.

All renderer windows use `contextIsolation: true`, `nodeIntegration: false`, a local Content Security Policy, and a narrow IPC bridge. Network calls are asynchronous and are not polled in the background.

## Provider behavior

Gemini uses Google's official Interactions API at `https://generativelanguage.googleapis.com/v1beta/interactions` with `x-goog-api-key`, `store:false`, stateless multimodal input, and typed function-call steps. The preferred internal model is `gemini-3.5-flash-lite`; the capability-aware fallback list is centralized and unknown models are not treated as screenshot/tool-capable.

Cloud provider tests call the provider API. Ollama detection calls the configured `/api/tags` endpoint and never invents model names. Task submission uses exactly one active AI brain and returns an explicit error when credentials, a model, or the local service is unavailable.

The active-agent manager cancels the previous task before a provider switch, rejects a second concurrent task, associates computer actions with a session token, and prevents renderer `save-settings` calls from bypassing the switch confirmation.

## Computer control and Live Mode

Computer actions cross the main-process boundary only after schema validation. The supported native tool actions are launch/open URL, focus/inspect windows, mouse movement/click/double-click/scroll, keyboard press/type, and screenshots. Destructive, sensitive, purchasing, messaging, installation, and security-changing work is confirmation-gated. There is no unrestricted shell execution path.

Gemini, Claude, OpenRouter, and Ollama each receive their provider-native tool format and return normalized calls. Codex CLI receives the same desktop-control capabilities through the optional Marjin MCP server. MCP calls are authenticated with an ephemeral random token over a loopback-only HTTP bridge and validated against the shared action policy. Computer Control must be enabled for all actions; Live Mode is additionally required for screenshots. Confirmation-gated actions still use Marjin's native confirmation dialog. The MCP server does not expose arbitrary shell execution.

The renderer receives only final assistant text, sanitized activity messages, and errors. Tool arguments, provider payloads, execution results, and screenshot file paths are not sent to the pill.

Live Mode is checked before every screenshot request. Off means no capture process is started; disabling it also terminates a capture already in progress. Authorized captures are written to a six-hour retention directory and the pill reports the active state through its Live notch.

## Legacy Rust files

The Rust files in the repository are retained from the original foundation and requirements. They are not started by the current Electron entry point and are not required for `npm run dev`.
