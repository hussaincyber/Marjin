#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

function argValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : '';
}
const configPath = argValue('--bridge-config');
if (!configPath) {
  process.stderr.write('Marjin MCP: missing --bridge-config path\n');
  process.exit(2);
}

const tools = [
  { name: 'marjin_screenshot', description: 'Capture the desktop through Marjin Live Mode. Requires Live Mode and Computer Control to be enabled.', inputSchema: { type: 'object', properties: { reason: { type: 'string', enum: ['agent_context', 'user_requested', 'window_verification'], default: 'agent_context' } }, additionalProperties: false } },
  { name: 'marjin_mouse_move', description: 'Move the mouse pointer to screen coordinates.', inputSchema: { type: 'object', properties: { x: { type: 'integer', minimum: 0 }, y: { type: 'integer', minimum: 0 } }, required: ['x', 'y'], additionalProperties: false } },
  { name: 'marjin_mouse_click', description: 'Click at optional screen coordinates.', inputSchema: { type: 'object', properties: { x: { type: 'integer', minimum: 0 }, y: { type: 'integer', minimum: 0 }, button: { type: 'string', enum: ['left', 'right', 'middle'], default: 'left' }, clicks: { type: 'integer', minimum: 1, maximum: 3, default: 1 } }, additionalProperties: false } },
  { name: 'marjin_mouse_double_click', description: 'Double-click at optional screen coordinates.', inputSchema: { type: 'object', properties: { x: { type: 'integer', minimum: 0 }, y: { type: 'integer', minimum: 0 } }, additionalProperties: false } },
  { name: 'marjin_mouse_scroll', description: 'Scroll the mouse wheel. Positive and negative values scroll in opposite directions.', inputSchema: { type: 'object', properties: { delta: { type: 'integer', minimum: -10000, maximum: 10000 } }, required: ['delta'], additionalProperties: false } },
  { name: 'marjin_type_text', description: 'Type printable text into the focused application.', inputSchema: { type: 'object', properties: { text: { type: 'string', minLength: 1, maxLength: 2000 } }, required: ['text'], additionalProperties: false } },
  { name: 'marjin_press_key', description: 'Press a key or key combination, for example CTRL+S or ENTER.', inputSchema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'], additionalProperties: false } },
  { name: 'marjin_focus_window', description: 'Focus a visible window by its title.', inputSchema: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'], additionalProperties: false } },
  { name: 'marjin_get_active_window', description: 'Get the title and process ID of the active window.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'marjin_list_windows', description: 'List visible desktop windows.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'marjin_launch_application', description: 'Launch an application by name. Marjin blocks terminals and sensitive system tools.', inputSchema: { type: 'object', properties: { application: { type: 'string', minLength: 1, maxLength: 80 } }, required: ['application'], additionalProperties: false } },
  { name: 'marjin_open_url', description: 'Open an HTTP or HTTPS URL in the default browser.', inputSchema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'], additionalProperties: false } },
];

const actionForTool = {
  marjin_screenshot: (a) => ({ type: 'take_screenshot', reason: a.reason || 'agent_context' }),
  marjin_mouse_move: (a) => ({ type: 'mouse_move', ...a }),
  marjin_mouse_click: (a) => ({ type: 'mouse_click', ...a }),
  marjin_mouse_double_click: (a) => ({ type: 'mouse_double_click', ...a }),
  marjin_mouse_scroll: (a) => ({ type: 'mouse_scroll', ...a }),
  marjin_type_text: (a) => ({ type: 'keyboard_type', ...a }),
  marjin_press_key: (a) => ({ type: 'keyboard_press', ...a }),
  marjin_focus_window: (a) => ({ type: 'focus_window', ...a }),
  marjin_get_active_window: () => ({ type: 'get_active_window' }),
  marjin_list_windows: () => ({ type: 'list_windows' }),
  marjin_launch_application: (a) => ({ type: 'launch_application', ...a }),
  marjin_open_url: (a) => ({ type: 'open_url', ...a }),
};

let bridgeConfig;
async function loadConfig() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      if (parsed.version === 1 && parsed.host === '127.0.0.1' && Number.isInteger(parsed.port) && parsed.token) return parsed;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Marjin is not running or its MCP bridge is unavailable. Expected ${path.basename(configPath)}. Open Marjin and try again.`);
}

function write(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}
function rpcError(id, code, message) {
  write({ jsonrpc: '2.0', id, error: { code, message } });
}

async function callBridge(action) {
  const response = await fetch(`http://${bridgeConfig.host}:${bridgeConfig.port}/v1/action`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${bridgeConfig.token}` },
    body: JSON.stringify(action),
    signal: AbortSignal.timeout(65000),
  });
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data.error || `Marjin bridge returned HTTP ${response.status}`);
  return data;
}

async function handle(message) {
  const { id, method, params = {} } = message;
  if (method === 'initialize') {
    write({ jsonrpc: '2.0', id, result: { protocolVersion: params.protocolVersion || '2025-03-26', capabilities: { tools: { listChanged: false } }, instructions: 'Use Marjin tools for desktop interaction. Actions require Marjin to be running with Computer Control enabled. Screenshots additionally require Live Mode to be enabled. Respect action failures and never claim an action succeeded unless its result confirms success. Do not attempt shell or arbitrary command execution through these tools.', serverInfo: { name: 'marjin-computer-control', version: '1.0.0' } } });
    return;
  }
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return;
  if (method === 'ping') { write({ jsonrpc: '2.0', id, result: {} }); return; }
  if (method === 'tools/list') { write({ jsonrpc: '2.0', id, result: { tools } }); return; }
  if (method === 'tools/call') {
    const name = String(params.name || '');
    const mapper = actionForTool[name];
    if (!mapper) { rpcError(id, -32602, `Unknown Marjin tool: ${name}`); return; }
    try {
      const result = await callBridge(mapper(params.arguments || {}));
      const content = [{ type: 'text', text: JSON.stringify({ ok: true, summary: result.summary || 'Action completed', data: result.data, expiresAt: result.expiresAt }) }];
      if (result.image) content.push({ type: 'image', data: result.image, mimeType: result.mimeType || 'image/png' });
      write({ jsonrpc: '2.0', id, result: { content, isError: false } });
    } catch (error) {
      write({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: String(error.message || error) }], isError: true } });
    }
    return;
  }
  if (id !== undefined) rpcError(id, -32601, `Method not found: ${method}`);
}

(async () => {
  try {
    bridgeConfig = await loadConfig();
    const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity, terminal: false });
    for await (const line of rl) {
      if (!line.trim()) continue;
      let message;
      try { message = JSON.parse(line); } catch { rpcError(null, -32700, 'Parse error'); continue; }
      await handle(message);
    }
  } catch (error) {
    process.stderr.write(`Marjin MCP: ${error.message}\n`);
    process.exitCode = 1;
  }
})();
