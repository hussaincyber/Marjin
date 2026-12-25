import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { assertTrustedRenderer, assertComputerControlEnabled } = require("../src/control/authorization.js");

const sender = {};
const trustedWindow = { webContents: sender, isDestroyed: () => false };
assert.equal(assertTrustedRenderer(sender, [trustedWindow]), true);
assert.throws(() => assertTrustedRenderer({}, [trustedWindow]), /trusted interface/);
assert.throws(() => assertTrustedRenderer(sender, [{ webContents: sender, isDestroyed: () => true }]), /trusted interface/);
assert.equal(assertComputerControlEnabled({ computerControl: { enabled: true } }), true);
assert.throws(() => assertComputerControlEnabled({ computerControl: { enabled: false } }), /disabled/);
assert.throws(() => assertComputerControlEnabled({}), /disabled/);

console.log("IPC authorization fixtures passed: trusted renderer allowlist and live settings gate.");
