const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { validateAction, requiresConfirmation } = require('../control/action-policy');
const { executeWindowsAction } = require('../control/windows-actions');

const MAX_BODY = 64 * 1024;

class MarjinMcpBridge {
  constructor({ userDataPath, isLiveModeEnabled, isComputerControlEnabled, isConfirmationsEnabled, liveModeService, dialog, getParentWindow } = {}) {
    this.userDataPath = userDataPath;
    this.isLiveModeEnabled = isLiveModeEnabled || (() => false);
    this.isComputerControlEnabled = isComputerControlEnabled || (() => false);
    this.isConfirmationsEnabled = isConfirmationsEnabled || (() => true);
    this.liveModeService = liveModeService;
    this.dialog = dialog;
    this.getParentWindow = getParentWindow || (() => undefined);
    this.server = null;
    this.configPath = path.join(userDataPath, 'mcp-bridge.json');
    this.token = crypto.randomBytes(32).toString('hex');
  }

  async start() {
    if (this.server) return;
    fs.mkdirSync(this.userDataPath, { recursive: true });
    this.server = http.createServer((req, res) => this.handle(req, res));
    await new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(0, '127.0.0.1', resolve);
    });
    const address = this.server.address();
    const config = { version: 1, host: '127.0.0.1', port: address.port, token: this.token };
    const temp = `${this.configPath}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(config), { mode: 0o600 });
    fs.renameSync(temp, this.configPath);
  }

  async handle(req, res) {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    if (req.method !== 'POST' || req.url !== '/v1/action') return send(404, { ok: false, error: 'Not found' });
    if (req.headers.authorization !== `Bearer ${this.token}`) return send(401, { ok: false, error: 'Unauthorized MCP client' });
    let raw = '';
    try {
      for await (const chunk of req) {
        raw += chunk.toString('utf8');
        if (Buffer.byteLength(raw) > MAX_BODY) return send(413, { ok: false, error: 'Request too large' });
      }
      const input = JSON.parse(raw || '{}');
      if (!this.isComputerControlEnabled()) return send(403, { ok: false, error: 'Computer Control is disabled in Marjin settings' });
      const action = validateAction(input);
      if (action.type === 'take_screenshot' && !this.isLiveModeEnabled()) {
        return send(403, { ok: false, error: 'Live Mode is off. Enable Live Mode in Marjin before taking screenshots.' });
      }

      if (action.type === 'take_screenshot') {
        const capture = await this.liveModeService.capture(action.reason, true);
        const image = fs.readFileSync(capture.file).toString('base64');
        return send(200, { ok: true, summary: 'Screenshot captured', image, mimeType: 'image/png', expiresAt: capture.expiresAt });
      }
      if (this.dialog && this.isConfirmationRequired(action)) {
        const result = await this.dialog.showMessageBox(this.getParentWindow(), {
          type: 'warning', buttons: ['Cancel', 'Allow once'], defaultId: 0, cancelId: 0,
          title: 'Marjin wants to control your computer',
          message: `Allow ${action.type.replaceAll('_', ' ')}?`,
          detail: `${action.application || action.url || action.text || action.key || ''}\nThis permission applies to one action only.`,
        });
        if (result.response !== 1) return send(200, { ok: false, declined: true, error: 'Action declined' });
      }
      const result = await executeWindowsAction(action);
      return send(200, result);
    } catch (error) {
      return send(400, { ok: false, error: String(error?.message || error) });
    }
  }

  isConfirmationRequired(action) {
    return this.showConfirmations() && requiresConfirmation(action);
  }

  showConfirmations() {
    return Boolean(this.isConfirmationsEnabled());
  }

  async stop() {
    if (this.server) {
      await new Promise((resolve) => this.server.close(resolve));
      this.server = null;
    }
    try { fs.rmSync(this.configPath, { force: true }); } catch {}
    this.token = '';
  }
}

module.exports = { MarjinMcpBridge };
