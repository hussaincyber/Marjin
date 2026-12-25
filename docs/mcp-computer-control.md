# Marjin MCP computer-control server

Marjin ships a local Model Context Protocol (MCP) server so Codex CLI can use Marjin's existing Windows automation bridge.

## Components

- `src/mcp/server.cjs`: dependency-free MCP stdio process launched by Codex.
- `src/mcp/bridge-service.cjs`: Electron main-process HTTP bridge, bound only to `127.0.0.1` on an ephemeral port.
- `scripts/install-codex-mcp.cjs`: registers the local stdio server with `codex mcp add`.

The Electron process creates `mcp-bridge.json` in its `userData` directory at startup. It contains the loopback port and a cryptographically random bearer token. The file is removed when Marjin exits. Do not commit or share this file.

## Install from source

1. Run Marjin (`npm run dev`) and leave it open.
2. Enable Computer Control in Marjin. Enable Live Mode too if Codex needs screenshots. The MCP bridge checks Computer Control on every action and additionally checks Live Mode for screenshots.
3. Run:

   ```powershell
   node scripts/install-codex-mcp.cjs
   ```

   If the app uses a non-default Electron user-data directory, pass its exact path:

   ```powershell
   node scripts/install-codex-mcp.cjs --user-data "C:\\Users\\you\\AppData\\Roaming\\marjin"
   ```

4. Restart Codex and verify with `codex mcp list` or `/mcp`.

The installer only replaces the Codex server entry named `marjin`; other MCP entries are left untouched. To remove the integration, run `codex mcp remove marjin`.

## Tools exposed

- `marjin_screenshot`
- `marjin_mouse_move`
- `marjin_mouse_click`
- `marjin_mouse_double_click`
- `marjin_mouse_scroll`
- `marjin_type_text`
- `marjin_press_key`
- `marjin_focus_window`
- `marjin_get_active_window`
- `marjin_list_windows`
- `marjin_launch_application`
- `marjin_open_url`

All action arguments pass through Marjin's existing `validateAction` policy and Windows executor. Launching an application and opening a URL retain the native one-action confirmation prompt when confirmations are enabled. Unsupported actions, including arbitrary shell execution, are rejected.

## Permission and lifecycle behavior

- Computer Control must be enabled.
- Live Mode must be enabled for screenshots. Other desktop actions require Computer Control.
- Turning Live Mode off immediately blocks subsequent requests; screenshot capture is delegated to `LiveModeService`.
- The MCP process cannot act when Marjin is closed.
- Restart Codex after restarting Marjin so the MCP process reads the newly generated bridge token and port.
- The bridge binds to loopback only and authenticates every request with a random token.

## Test

Run `npm run test:mcp` to test authentication, permission enforcement, screenshot return, invalid-action rejection, and credential cleanup.
