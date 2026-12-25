const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { MarjinMcpBridge } = require('../src/mcp/bridge-service.cjs');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marjin-mcp-'));
  let live = false;
  let control = true;
  const bridge = new MarjinMcpBridge({
    userDataPath: dir,
    isLiveModeEnabled: () => live,
    isComputerControlEnabled: () => control,
    isConfirmationsEnabled: () => true,
    liveModeService: { capture: async () => ({ file: path.join(dir, 'capture.png'), expiresAt: Date.now() + 1000 }) },
  });
  fs.writeFileSync(path.join(dir, 'capture.png'), Buffer.from('png-fixture'));
  await bridge.start();
  const config = JSON.parse(fs.readFileSync(bridge.configPath, 'utf8'));
  const post = (action, token = config.token) => fetch(`http://${config.host}:${config.port}/v1/action`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(action),
  });
  assert.equal((await post({ type: 'get_active_window' }, 'wrong')).status, 401, 'reject unauthenticated local clients');
  assert.equal((await post({ type: 'take_screenshot', reason: 'user_requested' })).status, 403, 'require Live Mode for screenshots');
  live = true;
  control = false;
  assert.equal((await post({ type: 'take_screenshot', reason: 'user_requested' })).status, 403, 'require Computer Control too');
  control = true;
  const shot = await post({ type: 'take_screenshot', reason: 'user_requested' });
  assert.equal(shot.status, 200, 'allow screenshot only after both permissions are enabled');
  const data = await shot.json();
  assert.equal(data.image, Buffer.from('png-fixture').toString('base64'));
  const invalid = await post({ type: 'run_shell', command: 'whoami' });
  assert.equal(invalid.status, 400, 'reject unsupported arbitrary actions');

  const mcpServer = path.resolve(__dirname, '../src/mcp/server.cjs');
  const child = spawn(process.execPath, [mcpServer, '--bridge-config', bridge.configPath], { stdio: ['pipe', 'pipe', 'pipe'] });
  let stdout = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  const waitFor = async (predicate) => {
    for (let i = 0; i < 40; i += 1) {
      if (predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error('Timed out waiting for MCP stdio response');
  };
  await waitFor(() => child.exitCode === null);
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }) + '\n');
  await waitFor(() => stdout.includes('"serverInfo"'));
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) + '\n');
  await waitFor(() => stdout.includes('"marjin_screenshot"'));
  assert.ok(stdout.includes('"marjin_mouse_click"'), 'MCP stdio server advertises desktop tools');
  child.kill();
  await bridge.stop();
  assert.equal(fs.existsSync(bridge.configPath), false, 'remove ephemeral bridge credentials on shutdown');
  fs.rmSync(dir, { recursive: true, force: true });
  process.stdout.write('Marjin MCP bridge tests passed\n');
})().catch((error) => { console.error(error); process.exit(1); });
