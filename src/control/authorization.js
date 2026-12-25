function assertTrustedRenderer(sender, windows = []) {
  const trusted = windows.some((window) => {
    if (!window || window.isDestroyed?.()) return false;
    return window.webContents === sender;
  });
  if (!trusted) throw new Error("This operation is only available from Marjin's trusted interface");
  return true;
}

function assertComputerControlEnabled(settings) {
  if (settings?.computerControl?.enabled !== true) {
    throw new Error("Computer Control is disabled in Marjin settings");
  }
  return true;
}

module.exports = { assertTrustedRenderer, assertComputerControlEnabled };
