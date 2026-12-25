#!/usr/bin/env node
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : '';
}
const userData = arg('--user-data') || path.join(process.env.APPDATA || path.join(process.env.USERPROFILE || process.cwd(), 'AppData', 'Roaming'), 'marjin');
const bridgeConfig = path.join(userData, 'mcp-bridge.json');
const server = path.resolve(__dirname, '..', 'src', 'mcp', 'server.cjs');
const codex = process.platform === 'win32' ? 'codex.exe' : 'codex';

const remove = spawnSync(codex, ['mcp', 'remove', 'marjin'], { stdio: 'inherit', shell: process.platform === 'win32' });
if (remove.error && remove.error.code === 'ENOENT') {
  process.stderr.write('Codex CLI was not found. Install/sign in to Codex CLI, then run this script again.\n');
  process.exit(1);
}
const add = spawnSync(codex, ['mcp', 'add', 'marjin', '--', process.execPath, server, '--bridge-config', bridgeConfig], { stdio: 'inherit', shell: process.platform === 'win32' });
if (add.error) {
  process.stderr.write(`Could not launch Codex CLI: ${add.error.message}\n`);
  process.exit(1);
}
if (add.status !== 0) process.exit(add.status || 1);
process.stdout.write('\nMarjin MCP registered with Codex. Keep Marjin running, enable Computer Control and Live Mode, then restart Codex and run: codex mcp list\n');
