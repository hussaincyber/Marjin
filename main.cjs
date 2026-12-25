const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, nativeImage, screen, safeStorage, dialog, shell } = require("electron");
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const http = require("node:http");
const { KokoroEngine } = require("./src/voice/kokoro-engine");
const { LinnetEngine } = require("./src/voice/linnet-engine");
const { KokoroModelInstaller, LinnetModelInstaller } = require("./src/voice/model-manager");
const { ElevenLabsEngine } = require("./src/voice/elevenlabs-engine");
const { CloudTTSEngine } = require("./src/voice/cloud-tts-engine");
const { GoogleDriveSettingsStore, selectSyncableSettings, applySyncedSettings } = require("./src/sync/google-drive-settings");
const { PROVIDER_DEFINITIONS, listModels, testConnection, complete, detectCodex, runCodex, invalidateCodexStatusCache } = require("./src/providers/provider-service");
const { GEMINI_PREFERRED_MODEL } = require("./src/providers/gemini-config");
const { MARJIN_DEFAULT_SYSTEM_PROMPT } = require("./src/providers/system-prompt");
const { ActiveAgentManager } = require("./src/agents/active-agent-manager");
const { executeWindowsAction } = require("./src/control/windows-actions");
const { LiveModeService } = require("./src/control/live-mode-service");
const { validateAction, requiresConfirmation } = require("./src/control/action-policy");
const { assertTrustedRenderer, assertComputerControlEnabled } = require("./src/control/authorization");
const { stripSensitiveSettings } = require("./src/security/settings-sanitizer");
const { runAgentTask } = require("./src/agent/agent-runtime");
const { ConversationMemory } = require("./src/agent/conversation-memory");
const { MarjinMcpBridge } = require("./src/mcp/bridge-service.cjs");

const root = __dirname;
// The pill plays speech after async model responses, so playback must not depend on a fresh user gesture.
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
let overlay;
let vignetteWindow;
let vignetteTimer;
let vignetteReady;
let settingsWindow;
let onboardingWindow;
let tray;
let oauthWindow;
let oauthServer;
let oauthTimeout;
let oauthPending = null;
let googleSyncTimer = null;
let googleSyncPromise = null;
let googleSyncAgain = false;
let googleSyncEpoch = 0;
let kokoroEngine;
let kokoroModelInstaller;
let kokoroInstallController;
let linnetEngine;
let linnetModelInstaller;
let linnetInstallController;
let elevenLabsEngine;
let cloudTTSEngine;
let liveModeService;
let mcpBridge;
let conversationMemory;
let activeAgentManager;
let googleSyncState = { status: "disconnected", lastSyncedAt: null, error: "" };
const googleDriveSettingsStore = new GoogleDriveSettingsStore();

const DEFAULT_SETTINGS = {
  shortcut: "CommandOrControl+Space",
  stopShortcut: "Shift+Escape",
  launchOnStartup: false,
  keepInTray: true,
  theme: "dark",
  material: "solid",
  accent: "#ff8510",
  primaryColor: "#0f1219",
  secondaryColor: "#171b25",
  transparency: 100,
  fontSize: 100,
  pillScale: 100,
  mascotScale: 100,
  mascotAnimation: true,
  avatarStyle: "fire",
  customAvatarPath: "",
  personalityPreset: "none",
  personalityPrompt: "",
  reducedMotion: false,
  liveMode: false,
  automaticDictation: true,
  autoSpeak: false,
  notificationsEnabled: true,
  notifyEveryLaunch: false,
  notificationShown: false,
  onboardingComplete: false,
  provider: "gemini",
  reasoningEffort: "medium",
  computerControl: { enabled: false, showConfirmations: true },
  providers: {
    codex: { model: "default" },
    gemini: { model: GEMINI_PREFERRED_MODEL },
    openai: { model: "gpt-4o-mini" },
    anthropic: { model: "claude-sonnet-4-5" },
    openrouter: { model: "" },
    deepseek: { model: "deepseek-v4-flash" },
    ollama: { baseUrl: "http://127.0.0.1:11434", model: "" },
  },
  voice: { engine: "kokoro", voiceId: "EXAVITQu4vr4xnSDxMaL", modelId: "eleven_multilingual_v2", voice: "bm_george", linnetVoice: "linnet-en-m1", cartesiaVoiceId: "f786b574-daa5-4673-aa0c-cbe3e8534c02", speechifyVoiceId: "geffen_32", speed: 0.95, volume: 100 },
};
let settings = structuredClone(DEFAULT_SETTINGS);

function getKokoroModelInstaller() {
  if (!kokoroModelInstaller) {
    const directory = process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, "Marjin", "Models", "kokoro-82m")
      : path.join(app.getPath("userData"), "Models", "kokoro-82m");
    kokoroModelInstaller = new KokoroModelInstaller(directory);
  }
  return kokoroModelInstaller;
}

function getLinnetModelInstaller() {
  if (!linnetModelInstaller) {
    const directory = process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, "Marjin", "Models", "linnet-en-35m")
      : path.join(app.getPath("userData"), "Models", "linnet-en-35m");
    linnetModelInstaller = new LinnetModelInstaller(directory);
  }
  return linnetModelInstaller;
}

function getLinnetBinaryPath() {
  const binaryName = process.platform === "win32" ? "marjin-linnet-sidecar.exe" : "marjin-linnet-sidecar";
  return app.isPackaged
    ? path.join(process.resourcesPath, "linnet", binaryName)
    : path.join(root, "native", "linnet-sidecar", "target", "release", binaryName);
}

function settingsPath() { return path.join(app.getPath("userData"), "settings.json"); }
function keyPath(provider) { return path.join(app.getPath("userData"), `${provider}-api-key.bin`); }
function googleTokenPath() { return path.join(app.getPath("userData"), "google-token.bin"); }
function googleSyncMetaPath() {
  const identity = settings?.googleAccount?.subject || settings?.googleAccount?.email || "unlinked";
  const accountKey = crypto.createHash("sha256").update(String(identity)).digest("hex").slice(0, 20);
  return path.join(app.getPath("userData"), `google-sync-meta-${accountKey}.json`);
}

function readGoogleTokens() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    return JSON.parse(safeStorage.decryptString(fs.readFileSync(googleTokenPath())));
  } catch { return null; }
}

function writeGoogleTokens(tokens) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("Windows secure storage is unavailable.");
  fs.mkdirSync(app.getPath("userData"), { recursive: true });
  fs.writeFileSync(googleTokenPath(), safeStorage.encryptString(JSON.stringify(tokens)), { mode: 0o600 });
}

function removeGoogleTokens() {
  try { fs.rmSync(googleTokenPath(), { force: true }); } catch {}
}

function readGoogleSyncMeta() {
  try { return JSON.parse(fs.readFileSync(googleSyncMetaPath(), "utf8")); }
  catch { return { updatedAt: 0, fileId: null, lastSyncedAt: null }; }
}

function writeGoogleSyncMeta(meta) {
  fs.mkdirSync(app.getPath("userData"), { recursive: true });
  fs.writeFileSync(googleSyncMetaPath(), JSON.stringify(meta, null, 2), { mode: 0o600 });
}

function emitGoogleSyncState(patch = {}) {
  googleSyncState = { ...googleSyncState, ...patch };
  settingsWindow?.webContents.send("google-sync-state", { ...googleSyncState });
}

function setGoogleAccount(account) {
  settings.googleAccount = account || null;
  saveSettings();
  settingsWindow?.webContents.send("google-account", settings.googleAccount);
}

function loadEnvironment() {
  for (const file of [path.join(root, ".env"), path.join(root, "Jarvis Key.env")]) {
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, "");
    }
  }
}

function loadSettings() {
  try {
    const saved = stripSensitiveSettings(JSON.parse(fs.readFileSync(settingsPath(), "utf8")));
    settings = {
      ...structuredClone(DEFAULT_SETTINGS),
      ...saved,
      providers: { ...structuredClone(DEFAULT_SETTINGS.providers), ...(saved.providers || {}) },
      voice: { ...structuredClone(DEFAULT_SETTINGS.voice), ...(saved.voice || {}) },
      computerControl: { ...structuredClone(DEFAULT_SETTINGS.computerControl), ...(saved.computerControl || {}) },
    };
    delete settings.liveModeAuthorization;
    if (/^deepseek-(chat|reasoner)$/.test(settings.providers.deepseek?.model)) settings.providers.deepseek.model = "deepseek-v4-flash";
    if (!settings.providers.gemini?.model) settings.providers.gemini.model = GEMINI_PREFERRED_MODEL;
    for (const config of Object.values(settings.providers)) delete config.enabled;
  } catch {}
}

function saveSettings() {
  fs.mkdirSync(app.getPath("userData"), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(stripSensitiveSettings(settings), null, 2), { mode: 0o600 });
}

function readSecret(provider) {
  try {
    const encrypted = fs.readFileSync(keyPath(provider));
    if (!safeStorage.isEncryptionAvailable()) return "";
    return safeStorage.decryptString(encrypted);
  } catch {
    return process.env[`${provider.toUpperCase()}_API_KEY`] || "";
  }
}

function writeSecret(provider, value) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("Windows secure storage is unavailable; the key was not saved.");
  fs.mkdirSync(app.getPath("userData"), { recursive: true });
  fs.writeFileSync(keyPath(provider), safeStorage.encryptString(String(value)), { mode: 0o600 });
}

function removeSecret(provider) {
  try { fs.rmSync(keyPath(provider), { force: true }); } catch {}
}

function isSupportedSecretProvider(provider) {
  return provider === "elevenlabs" || Boolean(PROVIDER_DEFINITIONS[provider]);
}

function publicSettings() {
  const safeSettings = stripSensitiveSettings(settings);
  const providerEntries = Object.entries(safeSettings.providers).map(([id, config]) => [
    id,
    { ...config, keyConfigured: Boolean(readSecret(id)) },
  ]);
  return {
    ...safeSettings,
    providers: Object.fromEntries(providerEntries),
    voice: {
      ...safeSettings.voice,
      elevenLabsKeyConfigured: Boolean(readSecret("elevenlabs")),
      cartesiaKeyConfigured: Boolean(readSecret("cartesia")),
      speechifyKeyConfigured: Boolean(readSecret("speechify")),
    },
    googleSyncState: { ...googleSyncState },
  };
}

const OVERLAY_WIDTH = 540;
const OVERLAY_HEIGHT = 540;

const gotInstanceLock = app.requestSingleInstanceLock();
if (!gotInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    showOverlay();
  });
}

function positionOverlay() {
  if (!overlay || overlay.isDestroyed()) return;
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const width = Math.min(OVERLAY_WIDTH, area.width);
  const height = area.height;
  const x = Math.round(area.x + (area.width - width) / 2);
  const y = area.y;
  overlay.setBounds({ x, y, width, height });
}

function applyWindowSettings() {
  if (!overlay || overlay.isDestroyed()) return;
  overlay.setOpacity(Math.max(0.5, Math.min(1, Number(settings.transparency || 100) / 100)));
  overlay.webContents.send("settings-updated", publicSettings());
  overlay.webContents.send("live-mode-state", liveModeService?.state() || { enabled: Boolean(settings.liveMode), active: false, retentionHours: 6 });
}

function showOpeningVignette() {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const accent = settings.avatarStyle === "orb" ? "#638bff" : settings.avatarStyle === "gemini" ? "#9b83ff" : settings.avatarStyle === "custom" ? (settings.accent || "#ff8510") : "#ff8510";
  const animate = () => {
    if (!vignetteWindow || vignetteWindow.isDestroyed()) return;
    vignetteWindow.setBounds(display.bounds);
    vignetteWindow.setAlwaysOnTop(true, "screen-saver");
    vignetteWindow.showInactive();
    vignetteWindow.webContents.executeJavaScript(`document.documentElement.style.setProperty("--glow", ${JSON.stringify(accent)}); document.body.classList.remove("active"); void document.body.offsetWidth; document.body.classList.add("active");`).catch(() => {});
    if (vignetteTimer) clearTimeout(vignetteTimer);
    vignetteTimer = setTimeout(() => { if (vignetteWindow && !vignetteWindow.isDestroyed()) vignetteWindow.hide(); }, 720);
  };
  if (vignetteWindow && !vignetteWindow.isDestroyed() && vignetteReady) { animate(); return; }
  vignetteWindow = new BrowserWindow({
    x: display.bounds.x, y: display.bounds.y, width: display.bounds.width, height: display.bounds.height,
    frame: false, transparent: true, backgroundColor: "#00000000", resizable: false, movable: false,
    minimizable: false, maximizable: false, closable: false, focusable: false, skipTaskbar: true,
    hasShadow: false, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
  });
  vignetteWindow.setIgnoreMouseEvents(true);
  vignetteWindow.setAlwaysOnTop(true, "screen-saver");
  vignetteReady = vignetteWindow.loadFile(path.join(root, "src", "frontend", "vignette.html"));
  vignetteReady.then(animate).catch(() => {});
}

function showOverlay() {
  const wasHidden = overlay && !overlay.isVisible();
  positionOverlay(); overlay?.show(); overlay?.focus();
  if (wasHidden) {
    overlay.webContents.send("pill-reset");
    showOpeningVignette();
  }
}
function hideOverlay() { overlay?.hide(); }
function toggleOverlay() { overlay?.isVisible() ? hideOverlay() : showOverlay(); }

function cancelActiveTask() {
  const cancelled = activeAgentManager?.cancel("user_cancelled");
  if (cancelled) {
    elevenLabsEngine?.stop();
    kokoroEngine?.stop();
    overlay?.webContents.send("agent-activity", { type: "task", state: "cancelled", message: "Task cancelled" });
    settingsWindow?.webContents.send("agent-activity", { type: "task", state: "cancelled", message: "Task cancelled" });
  }
  return { ok: Boolean(cancelled) };
}

function sendAgentActivity(activity) {
  const safeActivity = {
    type: String(activity?.type || "task"),
    state: String(activity?.state || ""),
    message: String(activity?.message || "").slice(0, 240),
  };
  overlay?.webContents.send("agent-activity", safeActivity);
  settingsWindow?.webContents.send("agent-activity", safeActivity);
}

function createOverlay() {
  overlay = new BrowserWindow({
    width: OVERLAY_WIDTH, height: OVERLAY_HEIGHT, frame: false, transparent: true, resizable: false,
    movable: false, skipTaskbar: true, show: false, alwaysOnTop: true, hasShadow: false,
    backgroundColor: "#00000000", icon: path.join(root, "GUI-References", "marjin-fire.png"),
    webPreferences: { preload: path.join(root, "preload.cjs"), contextIsolation: true, nodeIntegration: false },
  });
  overlay.setAlwaysOnTop(true, "floating");
  overlay.setIgnoreMouseEvents(true, { forward: true });
  overlay.loadFile(path.join(root, "src", "frontend", "pill.html"));
  overlay.on("closed", () => { overlay = null; });
}

function createSettingsWindow() {
  if (settingsWindow && !settingsWindow.isDestroyed()) { settingsWindow.show(); settingsWindow.focus(); return; }
  settingsWindow = new BrowserWindow({
    width: 1200, height: 820, minWidth: 920, minHeight: 640, backgroundColor: "#0b0e14",
     title: "Marjin Settings", icon: path.join(root, "GUI-References", "marjin-fire.png"),
    webPreferences: { preload: path.join(root, "preload.cjs"), contextIsolation: true, nodeIntegration: false },
  });
  settingsWindow.loadFile(path.join(root, "src", "frontend", "settings.html"));
  settingsWindow.on("closed", () => { settingsWindow = null; });
}

function createOnboardingWindow() {
  if (onboardingWindow && !onboardingWindow.isDestroyed()) { onboardingWindow.show(); onboardingWindow.focus(); return; }
  onboardingWindow = new BrowserWindow({
    width: 560, height: 500, resizable: false, backgroundColor: "#0f1219", title: "Welcome to Marjin",
    webPreferences: { preload: path.join(root, "preload.cjs"), contextIsolation: true, nodeIntegration: false },
  });
  onboardingWindow.loadFile(path.join(root, "src", "frontend", "onboarding.html"));
  onboardingWindow.on("closed", () => {
    if (!settings.onboardingComplete) {
      settings.onboardingComplete = true;
      saveSettings();
    }
    onboardingWindow = null;
  });
}

function createTray() {
  let icon = nativeImage.createFromPath(path.join(root, "GUI-References", "marjin-fire.png"));
  if (icon.isEmpty()) icon = nativeImage.createEmpty();
  tray = new Tray(icon.resize({ width: 16, height: 16 }));
  tray.setToolTip("Marjin");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Open Marjin", click: showOverlay },
    { label: "Settings", click: createSettingsWindow },
    { label: "Restart tutorial", click: createOnboardingWindow },
    { type: "separator" },
    { label: "Quit Marjin", click: () => app.quit() },
  ]));
  tray.on("click", toggleOverlay);
}

function notifyStartup() {
  if (process.platform !== "win32" || !tray || !settings.notificationsEnabled) return;
  if (settings.notificationShown && !settings.notifyEveryLaunch) return;
  tray.displayBalloon({
    title: "Marjin",
    content: "Marjin has been minimized to your system tray. Press Ctrl + Space to open it.",
    iconType: "info",
  });
  settings.notificationShown = true;
  saveSettings();
}

function closeGoogleOAuthServer() {
  if (oauthTimeout) clearTimeout(oauthTimeout);
  oauthTimeout = null;
  oauthPending = null;
  if (oauthServer) {
    const server = oauthServer;
    oauthServer = null;
    try { server.close(); } catch {}
  }
}

function oauthCallbackPage(message) {
  const safe = String(message || "You can close this browser tab and return to Marjin.")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return `<!doctype html><html><meta charset="utf-8"><title>Marjin Google sign-in</title><body style="font:16px Segoe UI,Arial;background:#10131a;color:#f5f5f5;display:grid;place-items:center;height:90vh"><main><h2>Marjin</h2><p>${safe}</p></main></body></html>`;
}

async function exchangeGoogleCode(code, verifier, redirectUri) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      code_verifier: verifier,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(20000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token) {
    throw new Error(body.error_description || body.error || "Google did not return an access token.");
  }
  return {
    ...body,
    expires_at: Date.now() + Math.max(0, Number(body.expires_in) || 3600) * 1000,
  };
}

async function completeGoogleSignIn(code) {
  const pending = oauthPending;
  if (!pending) throw new Error("This Google sign-in request is no longer active.");
  const tokens = await exchangeGoogleCode(code, pending.verifier, pending.redirectUri);
  const profileResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
    signal: AbortSignal.timeout(15000),
  });
  const profile = await profileResponse.json().catch(() => ({}));
  if (!profileResponse.ok || !profile.email) {
    throw new Error(profile.error_description || profile.error?.message || "Google account information could not be retrieved.");
  }
  const previousTokens = readGoogleTokens();
  const previousSubject = settings.googleAccount?.subject;
  if (!tokens.refresh_token && previousTokens?.refresh_token && previousSubject && previousSubject === profile.sub) {
    tokens.refresh_token = previousTokens.refresh_token;
  }
  if (!tokens.refresh_token) {
    throw new Error("Google did not issue a refresh token. Disconnect the account and try signing in again with consent.");
  }
  writeGoogleTokens(tokens);
  setGoogleAccount({
    email: profile.email,
    picture: profile.picture || "",
    name: profile.name || profile.given_name || "Google account",
    subject: profile.sub || "",
  });
  emitGoogleSyncState({ status: "syncing", error: "" });
  closeGoogleOAuthServer();
  await synchronizeGoogleSettings();
}

async function googleSignIn() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    await dialog.showMessageBox(settingsWindow || overlay, {
      type: "info",
      title: "Google sign-in setup required",
      message: "Add GOOGLE_CLIENT_ID to Marjin's local .env file.",
      detail: "Use a Google OAuth client with the Desktop app type. Client secrets are not used by Marjin's public desktop OAuth flow.",
    });
    return { ok: false, reason: "missing_google_oauth_config" };
  }

  closeGoogleOAuthServer();
  const state = crypto.randomBytes(32).toString("hex");
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");

  oauthServer = http.createServer(async (request, response) => {
    let callback;
    try { callback = new URL(request.url, "http://127.0.0.1"); }
    catch {
      response.writeHead(400); response.end("Invalid callback request.");
      return;
    }
    if (request.method !== "GET" || callback.pathname !== "/oauth/callback") {
      response.writeHead(404); response.end("Not found.");
      return;
    }
    const receivedState = callback.searchParams.get("state") || "";
    const expectedState = oauthPending?.state || "";
    const validState = Boolean(expectedState) && receivedState.length === expectedState.length
      && crypto.timingSafeEqual(Buffer.from(receivedState), Buffer.from(expectedState));
    if (!validState) {
      response.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
      response.end(oauthCallbackPage("Sign-in verification failed. Return to Marjin and try again."));
      return;
    }
    if (callback.searchParams.has("error")) {
      const error = callback.searchParams.get("error");
      response.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
      response.end(oauthCallbackPage("Google sign-in was cancelled or denied. You can return to Marjin."));
      emitGoogleSyncState({ status: "error", error: `Google sign-in was not completed: ${error}` });
      settingsWindow?.webContents.send("google-sign-in-error", `Google sign-in was not completed: ${error}`);
      closeGoogleOAuthServer();
      return;
    }
    const code = callback.searchParams.get("code");
    if (!code) {
      response.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
      response.end(oauthCallbackPage("Google did not return an authorization code. Return to Marjin and try again."));
      closeGoogleOAuthServer();
      return;
    }
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    response.end(oauthCallbackPage("Sign-in complete. Return to Marjin; your settings are now syncing."));
    try {
      await completeGoogleSignIn(code);
    } catch (error) {
      emitGoogleSyncState({ status: "error", error: error.message });
      settingsWindow?.webContents.send("google-sign-in-error", error.message);
      closeGoogleOAuthServer();
    }
  });

  await new Promise((resolve, reject) => {
    oauthServer.once("error", reject);
    oauthServer.listen(0, "127.0.0.1", resolve);
  }).catch((error) => {
    closeGoogleOAuthServer();
    throw new Error(`Could not start the local Google sign-in callback: ${error.message}`);
  });

  const port = oauthServer.address().port;
  const redirectUri = `http://127.0.0.1:${port}/oauth/callback`;
  oauthPending = { state, verifier, redirectUri };
  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile https://www.googleapis.com/auth/drive.appdata",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    access_type: "offline",
    prompt: "consent",
  }).toString();

  try {
    await shell.openExternal(authUrl.toString());
  } catch (error) {
    closeGoogleOAuthServer();
    return { ok: false, error: `Could not open the system browser: ${error.message}` };
  }

  oauthTimeout = setTimeout(() => {
    emitGoogleSyncState({ status: "error", error: "Google sign-in timed out. Please try again." });
    closeGoogleOAuthServer();
  }, 3 * 60 * 1000);
  return { ok: true, pending: true };
}

async function getGoogleAccessToken() {
  let tokens = readGoogleTokens();
  if (!tokens?.access_token) throw new Error("Google account is not connected. Sign in again.");
  if (Number(tokens.expires_at || 0) > Date.now() + 60000) return tokens.access_token;
  if (!tokens.refresh_token) throw new Error("Google sign-in expired. Sign in again to reconnect settings sync.");

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID || "",
      refresh_token: tokens.refresh_token,
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(20000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token) {
    if (body.error === "invalid_grant") {
      removeGoogleTokens();
      setGoogleAccount(null);
    }
    throw new Error(body.error_description || body.error || "Google access token refresh failed.");
  }
  tokens = {
    ...tokens,
    ...body,
    refresh_token: body.refresh_token || tokens.refresh_token,
    expires_at: Date.now() + Math.max(0, Number(body.expires_in) || 3600) * 1000,
  };
  writeGoogleTokens(tokens);
  return tokens.access_token;
}

async function driveReadWithRefresh() {
  let accessToken = await getGoogleAccessToken();
  try { return await googleDriveSettingsStore.read(accessToken); }
  catch (error) {
    if (error.status !== 401 && !/HTTP 401/.test(error.message)) throw error;
    const tokens = readGoogleTokens();
    if (!tokens?.refresh_token) throw error;
    tokens.expires_at = 0;
    writeGoogleTokens(tokens);
    accessToken = await getGoogleAccessToken();
    return googleDriveSettingsStore.read(accessToken);
  }
}

async function driveWriteWithRefresh(document, fileId) {
  let accessToken = await getGoogleAccessToken();
  try { return await googleDriveSettingsStore.write(accessToken, document, fileId); }
  catch (error) {
    if (error.status !== 401 && !/HTTP 401/.test(error.message)) throw error;
    const tokens = readGoogleTokens();
    if (!tokens?.refresh_token) throw error;
    tokens.expires_at = 0;
    writeGoogleTokens(tokens);
    accessToken = await getGoogleAccessToken();
    return googleDriveSettingsStore.write(accessToken, document, fileId);
  }
}

async function synchronizeGoogleSettingsOnce() {
  const syncEpoch = googleSyncEpoch;
  if (!readGoogleTokens()) {
    emitGoogleSyncState({ status: "disconnected", error: "" });
    return { ok: false, reason: "not_connected" };
  }
  emitGoogleSyncState({ status: "syncing", error: "" });
  try {
    const remote = await driveReadWithRefresh();
    if (syncEpoch !== googleSyncEpoch) return { ok: false, reason: "signed_out" };
    const meta = readGoogleSyncMeta();
    if (remote && !meta.dirty && Number(remote.document.updatedAt || 0) > Number(meta.updatedAt || 0)) {
      settings = applySyncedSettings(settings, remote.document.settings);
      if (activeAgentManager && settings.provider && activeAgentManager.snapshot().provider !== settings.provider) {
        activeAgentManager.switch(settings.provider);
        settingsWindow?.webContents.send("active-agent-state", activeAgentManager.snapshot());
      }
      saveSettings();
      writeGoogleSyncMeta({
        updatedAt: Number(remote.document.updatedAt),
        fileId: remote.fileId,
        lastSyncedAt: Date.now(),
        dirty: false,
      });
      applyWindowSettings();
      settingsWindow?.webContents.send("settings-updated", publicSettings());
      emitGoogleSyncState({ status: "synced", lastSyncedAt: Date.now(), error: "" });
      return { ok: true, direction: "download" };
    }

    const updatedAt = Math.max(Date.now(), Number(meta.updatedAt || 0) + 1);
    const document = {
      schemaVersion: 1,
      updatedAt,
      settings: selectSyncableSettings(settings),
    };
    let saved;
    try {
      saved = await driveWriteWithRefresh(document, remote?.fileId || meta.fileId || null);
    } catch (error) {
      if ((error.status !== 404 && error.code !== 404 && !/HTTP 404/.test(error.message)) || !(remote?.fileId || meta.fileId)) throw error;
      saved = await driveWriteWithRefresh(document, null);
    }
    if (syncEpoch !== googleSyncEpoch) return { ok: false, reason: "signed_out" };
    const latestMeta = readGoogleSyncMeta();
    writeGoogleSyncMeta({
      updatedAt,
      fileId: saved.id || remote?.fileId || meta.fileId || null,
      lastSyncedAt: Date.now(),
      dirty: Number(latestMeta.updatedAt || 0) > Number(meta.updatedAt || 0),
    });
    emitGoogleSyncState({ status: "synced", lastSyncedAt: Date.now(), error: "" });
    return { ok: true, direction: "upload" };
  } catch (error) {
    if (syncEpoch !== googleSyncEpoch) return { ok: false, reason: "signed_out" };
    emitGoogleSyncState({ status: "error", error: error.message });
    return { ok: false, error: error.message };
  }
}

async function synchronizeGoogleSettings() {
  if (googleSyncPromise) {
    googleSyncAgain = true;
    return googleSyncPromise;
  }
  googleSyncPromise = (async () => {
    let result;
    do {
      googleSyncAgain = false;
      result = await synchronizeGoogleSettingsOnce();
    } while (googleSyncAgain);
    return result;
  })();
  try { return await googleSyncPromise; }
  finally {
    googleSyncPromise = null;
    googleSyncAgain = false;
  }
}

function scheduleGoogleSettingsSync() {
  if (!settings.googleAccount || !readGoogleTokens()) return;
  if (googleSyncTimer) clearTimeout(googleSyncTimer);
  emitGoogleSyncState({ status: "pending", error: "" });
  googleSyncTimer = setTimeout(() => {
    googleSyncTimer = null;
    synchronizeGoogleSettings();
  }, 1000);
}

function cleanPatch(next = {}) {
  const allowed = ["shortcut", "stopShortcut", "launchOnStartup", "keepInTray", "theme", "material", "accent", "primaryColor", "secondaryColor", "transparency", "fontSize", "pillScale", "mascotScale", "mascotAnimation", "avatarStyle", "personalityPreset", "personalityPrompt", "reducedMotion", "liveMode", "automaticDictation", "autoSpeak", "notificationsEnabled", "notifyEveryLaunch", "onboardingComplete", "provider", "reasoningEffort"];
  const patch = Object.fromEntries(allowed.filter((key) => key in next).map((key) => [key, next[key]]));
  if ("material" in patch && !["solid", "glass"].includes(patch.material)) delete patch.material;
  for (const key of ["accent", "primaryColor", "secondaryColor"]) {
    if (key in patch && !/^#[0-9a-f]{6}$/i.test(patch[key])) delete patch[key];
  }
  for (const key of ["transparency", "fontSize", "pillScale", "mascotScale"]) {
    if (key in patch) patch[key] = Math.max(50, Math.min(150, Number(patch[key]) || 100));
  }
  if (next.voice && typeof next.voice === "object") patch.voice = {
    ...settings.voice,
    ...(next.voice.engine ? { engine: ["elevenlabs", "cartesia", "speechify", "kokoro", "linnet"].includes(next.voice.engine) ? next.voice.engine : settings.voice.engine } : {}),
    ...(typeof next.voice.voice === "string" ? { voice: String(next.voice.voice).slice(0, 120) } : {}),
    ...(typeof next.voice.voiceId === "string" ? { voiceId: String(next.voice.voiceId).slice(0, 120) } : {}),
    ...(typeof next.voice.cartesiaVoiceId === "string" ? { cartesiaVoiceId: String(next.voice.cartesiaVoiceId).slice(0, 160) } : {}),
    ...(typeof next.voice.speechifyVoiceId === "string" ? { speechifyVoiceId: String(next.voice.speechifyVoiceId).slice(0, 120) } : {}),
    ...(typeof next.voice.linnetVoice === "string" && ["linnet-en-m1", "linnet-en-f1"].includes(next.voice.linnetVoice) ? { linnetVoice: next.voice.linnetVoice } : {}),
    ...(typeof next.voice.modelId === "string" ? { modelId: String(next.voice.modelId).slice(0, 120) } : {}),
    ...(next.voice.speed !== undefined && Number.isFinite(Number(next.voice.speed)) ? { speed: Math.max(0.5, Math.min(2, Number(next.voice.speed))) } : {}),
    ...(next.voice.volume !== undefined && Number.isFinite(Number(next.voice.volume)) ? { volume: Math.max(0, Math.min(100, Number(next.voice.volume))) } : {}),
  };
  if ("avatarStyle" in patch && !["fire", "orb", "gemini", "custom"].includes(patch.avatarStyle)) delete patch.avatarStyle;
  if ("personalityPreset" in patch && !["none", "concise", "friendly", "professional", "custom"].includes(patch.personalityPreset)) delete patch.personalityPreset;
  if ("personalityPrompt" in patch) patch.personalityPrompt = String(patch.personalityPrompt || "").slice(0, 4000);
  if (typeof next.customAvatarPath === "string" && next.customAvatarPath.startsWith(path.join(app.getPath("userData"), "avatars") + path.sep)) patch.customAvatarPath = next.customAvatarPath;
  if (next.providers && typeof next.providers === "object") {
    patch.providers = { ...settings.providers };
    for (const id of Object.keys(PROVIDER_DEFINITIONS)) {
      if (!next.providers[id]) continue;
       patch.providers[id] = { ...settings.providers[id], ...Object.fromEntries(Object.entries(next.providers[id]).filter(([key]) => ["model", "baseUrl"].includes(key))) };
    }
  }
  if (next.computerControl && typeof next.computerControl === "object") {
    patch.computerControl = {
      ...settings.computerControl,
      ...Object.fromEntries(Object.entries(next.computerControl).filter(([key]) => ["enabled", "showConfirmations"].includes(key))),
    };
  }
  return patch;
}

app.whenReady().then(() => {
  loadEnvironment();
  loadSettings();
  activeAgentManager = new ActiveAgentManager({
    providerDefinitions: PROVIDER_DEFINITIONS,
    getSettings: () => settings,
    saveSettings: () => saveSettings(),
  });
  activeAgentManager.initialize();
  settings.provider = activeAgentManager.snapshot().provider;
  createOverlay();
  conversationMemory = safeStorage.isEncryptionAvailable()
    ? new ConversationMemory(path.join(app.getPath("userData"), "conversation-memory.json"), {
      encrypt: (value) => safeStorage.encryptString(value),
      decrypt: (value) => safeStorage.decryptString(value),
    })
    : null;
  liveModeService = new LiveModeService({
    userDataPath: app.getPath("userData"),
    isEnabled: () => Boolean(settings.liveMode),
    onStateChange: (state) => {
      overlay?.webContents.send("live-mode-state", state);
      settingsWindow?.webContents.send("live-mode-state", state);
    },
  });
  liveModeService.purgeCaptures();
  mcpBridge = new MarjinMcpBridge({
    userDataPath: app.getPath("userData"),
    isLiveModeEnabled: () => Boolean(settings.liveMode),
    isComputerControlEnabled: () => Boolean(settings.computerControl?.enabled),
    isConfirmationsEnabled: () => Boolean(settings.computerControl?.showConfirmations),
    liveModeService,
    dialog,
    getParentWindow: () => settingsWindow || overlay,
  });
  mcpBridge.start().catch((error) => console.error("Marjin MCP bridge failed to start:", error));
  createTray();
  if (!globalShortcut.register(settings.shortcut, toggleOverlay)) settings.shortcut = DEFAULT_SETTINGS.shortcut;
  if (!globalShortcut.register(settings.stopShortcut || DEFAULT_SETTINGS.stopShortcut, cancelActiveTask)) {
    settings.stopShortcut = DEFAULT_SETTINGS.stopShortcut;
    globalShortcut.register(settings.stopShortcut, cancelActiveTask);
  }
  screen.on("display-metrics-changed", () => positionOverlay());
  screen.on("display-added", () => positionOverlay());
  screen.on("display-removed", () => positionOverlay());
  app.setLoginItemSettings({ openAtLogin: Boolean(settings.launchOnStartup) });
  applyWindowSettings();
  if (settings.googleAccount && readGoogleTokens()) scheduleGoogleSettingsSync();
  setTimeout(() => {
    notifyStartup();
    if (!settings.onboardingComplete) createOnboardingWindow();
  }, 450);
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  if (googleSyncTimer) clearTimeout(googleSyncTimer);
  closeGoogleOAuthServer();
  mcpBridge?.stop();
  elevenLabsEngine?.stop();
  kokoroEngine?.stop();
});

ipcMain.handle("get-settings", () => publicSettings());
ipcMain.handle("save-settings", (_event, next) => {
  if (next && typeof next === "object" && next.provider && next.provider !== settings.provider) {
    return { ok: false, reason: "use-active-agent-switch", activeAgent: activeAgentManager?.snapshot() };
  }
  const patch = cleanPatch(next);
  const previousShortcut = settings.shortcut;
  const previousStopShortcut = settings.stopShortcut || DEFAULT_SETTINGS.stopShortcut;
  settings = { ...settings, ...patch, providers: patch.providers || settings.providers, voice: patch.voice || settings.voice, computerControl: patch.computerControl || settings.computerControl };
  if (patch.shortcut && patch.shortcut !== previousShortcut) {
    globalShortcut.unregisterAll();
    if (!globalShortcut.register(patch.shortcut, toggleOverlay)) {
      settings.shortcut = previousShortcut;
      globalShortcut.register(previousShortcut, toggleOverlay);
      globalShortcut.register(settings.stopShortcut || DEFAULT_SETTINGS.stopShortcut, cancelActiveTask);
      return { ok: false, reason: "shortcut_unavailable" };
    }
    globalShortcut.register(settings.stopShortcut || DEFAULT_SETTINGS.stopShortcut, cancelActiveTask);
  }
  if (patch.stopShortcut) {
    globalShortcut.unregister(previousStopShortcut);
    if (!globalShortcut.register(patch.stopShortcut, cancelActiveTask)) {
      settings.stopShortcut = DEFAULT_SETTINGS.stopShortcut;
      globalShortcut.register(settings.stopShortcut, cancelActiveTask);
      return { ok: false, reason: "stop_shortcut_unavailable" };
    }
  }
  if ("launchOnStartup" in patch) app.setLoginItemSettings({ openAtLogin: Boolean(settings.launchOnStartup) });
  if (!settings.liveMode) liveModeService?.blockAll();
  else liveModeService?.setActive(false);
  saveSettings();
  if (Object.keys(patch).some((key) => ["theme", "accent", "primaryColor", "secondaryColor", "transparency", "fontSize", "pillScale", "mascotScale", "mascotAnimation", "reducedMotion", "autoSpeak", "provider", "reasoningEffort", "providers", "voice", "material"].includes(key))) {
    const meta = readGoogleSyncMeta();
    writeGoogleSyncMeta({ ...meta, updatedAt: Math.max(Date.now(), Number(meta.updatedAt || 0) + 1), dirty: true });
    scheduleGoogleSettingsSync();
  }
  applyWindowSettings();
  settingsWindow?.webContents.send("settings-updated", publicSettings());
  settingsWindow?.webContents.send("active-agent-state", activeAgentManager?.snapshot());
  return { ok: true, settings: publicSettings() };
});
ipcMain.handle("get-active-agent", () => activeAgentManager?.snapshot() || { provider: settings.provider, model: settings.providers[settings.provider]?.model || "", busy: false, sessionId: null });
ipcMain.handle("cancel-task", () => cancelActiveTask());
ipcMain.handle("switch-active-agent", async (_event, provider) => {
  const target = String(provider || "");
  const current = activeAgentManager.snapshot();
  if (target === current.provider) return { ok: true, activeAgent: current };
  const fromLabel = PROVIDER_DEFINITIONS[current.provider]?.label || current.provider;
  const toLabel = PROVIDER_DEFINITIONS[target]?.label || target;
  const confirmation = await dialog.showMessageBox(settingsWindow || overlay, {
    type: "question", buttons: ["Cancel", "Switch active brain"], defaultId: 0, cancelId: 0,
    title: "Switch Marjin's active AI brain",
    message: `Switch from ${fromLabel} to ${toLabel}?`,
    detail: "Only one provider can receive tasks. The current task will be cancelled before the switch.",
  });
  if (confirmation.response !== 1) return { ok: false, cancelled: true, activeAgent: current };
  try {
    const activeAgent = activeAgentManager.switch(target);
    const meta = readGoogleSyncMeta();
    writeGoogleSyncMeta({ ...meta, updatedAt: Math.max(Date.now(), Number(meta.updatedAt || 0) + 1), dirty: true });
    scheduleGoogleSettingsSync();
    settingsWindow?.webContents.send("settings-updated", publicSettings());
    settingsWindow?.webContents.send("active-agent-state", activeAgent);
    return { ok: true, activeAgent };
  } catch (error) { return { ok: false, error: error.message, activeAgent: current }; }
});
ipcMain.handle("open-settings", createSettingsWindow);
ipcMain.handle("close-overlay", hideOverlay);
ipcMain.handle("google-sign-in", googleSignIn);
ipcMain.handle("google-sync-state", () => ({ ...googleSyncState }));
ipcMain.handle("google-sign-out", async () => {
  const tokens = readGoogleTokens();
  googleSyncEpoch += 1;
  googleSyncAgain = false;
  if (googleSyncTimer) clearTimeout(googleSyncTimer);
  googleSyncTimer = null;
  closeGoogleOAuthServer();
  removeGoogleTokens();
  setGoogleAccount(null);
  emitGoogleSyncState({ status: "disconnected", lastSyncedAt: null, error: "" });
  if (tokens?.refresh_token || tokens?.access_token) {
    const token = tokens.refresh_token || tokens.access_token;
    try {
      await fetch("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token }),
        signal: AbortSignal.timeout(8000),
      });
    } catch {}
  }
  return { ok: true };
});
ipcMain.on("set-overlay-interactive", (_event, interactive) => {
  if (!overlay || overlay.isDestroyed()) return;
  if (interactive) overlay.setIgnoreMouseEvents(false);
  else overlay.setIgnoreMouseEvents(true, { forward: true });
});
ipcMain.handle("resize-overlay", () => {
  positionOverlay();
  return { ok: true };
});
ipcMain.handle("open-onboarding", createOnboardingWindow);
ipcMain.handle("complete-onboarding", (_event, completed = true) => {
  settings.onboardingComplete = Boolean(completed);
  saveSettings();
  onboardingWindow?.close();
  return { ok: true };
});
ipcMain.handle("open-external", (_event, url) => {
  try {
    const parsed = new URL(url);
    if (["https:", "http:"].includes(parsed.protocol)) return shell.openExternal(parsed.toString());
  } catch {}
  return false;
});
ipcMain.handle("provider-save-key", (_event, provider, value) => {
  if (!isSupportedSecretProvider(provider) || typeof value !== "string" || !value.trim()) return { ok: false, error: "Enter a valid API key." };
  try { writeSecret(provider, value.trim()); return { ok: true, settings: publicSettings() }; } catch (error) { return { ok: false, error: error.message }; }
});
ipcMain.handle("provider-remove-key", (_event, provider) => {
  if (!isSupportedSecretProvider(provider)) return { ok: false, error: "Unknown provider." };
  removeSecret(provider);
  return { ok: true, settings: publicSettings() };
});
ipcMain.handle("provider-test", async (_event, provider) => {
  try {
    const result = await testConnection(provider, settings.providers[provider] || {}, readSecret(provider));
    return { ...result, settings: publicSettings() };
  } catch (error) { return { ok: false, error: error.message }; }
});
ipcMain.handle("provider-models", async (_event, provider) => {
  try {
    const models = await listModels(provider, { key: readSecret(provider), baseUrl: settings.providers[provider]?.baseUrl });
    return { ok: true, models };
  } catch (error) { return { ok: false, error: error.message, models: [] }; }
});
ipcMain.handle("open-ollama-download", () => shell.openExternal("https://ollama.com/download"));
ipcMain.handle("avatar-import", async () => {
  const result = await dialog.showOpenDialog(settingsWindow || overlay, {
    title: "Choose a Marjin avatar",
    properties: ["openFile"],
    filters: [{ name: "Avatar media", extensions: ["png", "jpg", "jpeg", "svg", "mp4", "webp"] }],
  });
  if (result.canceled || !result.filePaths?.[0]) return { ok: false, cancelled: true };
  const source = result.filePaths[0];
  const stat = fs.statSync(source);
  const ext = path.extname(source).toLowerCase();
  const maxBytes = ext === ".mp4" ? 24 * 1024 * 1024 : 8 * 1024 * 1024;
  if (![".png", ".jpg", ".jpeg", ".svg", ".mp4", ".webp"].includes(ext)) return { ok: false, error: "Choose PNG, JPG, SVG, WEBP, or MP4 media." };
  if (!stat.isFile() || stat.size > maxBytes) return { ok: false, error: `Avatar file is too large (maximum ${ext === ".mp4" ? "24 MB" : "8 MB"}).` };
  const directory = path.join(app.getPath("userData"), "avatars");
  fs.mkdirSync(directory, { recursive: true });
  const target = path.join(directory, `avatar${ext}`);
  fs.copyFileSync(source, target);
  return { ok: true, path: target, name: path.basename(source), mediaType: ext === ".mp4" ? "video" : "image" };
});
ipcMain.handle("avatar-load", async () => {
  const file = settings.customAvatarPath;
  if (!file) return { ok: false, error: "No custom avatar selected." };
  const directory = path.join(app.getPath("userData"), "avatars") + path.sep;
  if (!file.startsWith(directory) || !fs.existsSync(file)) return { ok: false, error: "Custom avatar file is unavailable." };
  const ext = path.extname(file).toLowerCase();
  const mime = ({ ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp", ".mp4": "video/mp4" })[ext];
  if (!mime) return { ok: false, error: "Unsupported avatar media type." };
  return { ok: true, mime, media: fs.readFileSync(file).toString("base64"), mediaType: ext === ".mp4" ? "video" : "image" };
});

ipcMain.handle("codex-login", async () => {
  try {
    if (process.platform !== "win32") return { ok: false, error: "Open a terminal and run `codex login` to connect your ChatGPT account." };
    const terminal = spawn("cmd.exe", ["/d", "/c", "start", "Marjin Codex Sign-in", "cmd.exe", "/k", "codex login"], {
      detached: true, stdio: "ignore", windowsHide: false,
    });
    terminal.on("error", () => {});
    terminal.unref();
    invalidateCodexStatusCache();
    return { ok: true, pending: true, message: "Complete Codex sign-in in the new terminal window, then return to Marjin." };
  } catch (error) { return { ok: false, error: error.message }; }
});
ipcMain.handle("codex-status", async () => detectCodex({ force: true }));
ipcMain.handle("ollama-discovery", async () => {
  const config = settings.providers.ollama || {};
  try {
    const models = await listModels("ollama", { baseUrl: config.baseUrl });
    return { ok: true, models, warning: models.some((model) => model.size > 16 * 1024 ** 3) ? "One or more models are larger than 16 GB and may need significant memory." : "" };
  } catch (error) { return { ok: false, models: [], error: error.message }; }
});
ipcMain.handle("ollama-download", async () => {
  const target = path.join(app.getPath("downloads"), "OllamaSetup.exe");
  try {
    const response = await fetch("https://ollama.com/download/OllamaSetup.exe");
    if (!response.ok || !response.body) throw new Error(`Ollama download failed (HTTP ${response.status})`);
    const total = Number(response.headers.get("content-length") || 0);
    const file = fs.createWriteStream(target);
    const reader = response.body.getReader();
    let received = 0;
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      received += chunk.value.byteLength;
      file.write(Buffer.from(chunk.value));
      settingsWindow?.webContents.send("ollama-download-progress", { received, total, percent: total ? Math.round(received / total * 100) : null });
    }
    await new Promise((resolve, reject) => { file.on("error", reject); file.end(resolve); });
    await shell.openPath(target);
    return { ok: true, file: target };
  } catch (error) { return { ok: false, error: error.message }; }
});
ipcMain.handle("live-mode-state", () => liveModeService?.state() || { enabled: false, active: false, retentionHours: 6 });
ipcMain.handle("capture-screenshot", async (_event, reason) => {
  try {
    assertTrustedRenderer(_event.sender, [settingsWindow, overlay]);
    const capture = await liveModeService.capture(String(reason || ""), true);
    return { ok: true, expiresAt: capture.expiresAt, reason: capture.reason };
  }
  catch (error) { return { ok: false, error: error.message }; }
});
ipcMain.handle("execute-computer-action", async (_event, input) => {
  try {
    assertTrustedRenderer(_event.sender, [settingsWindow, overlay]);
    if (!input?.sessionId) return { ok: false, error: "An active AI execution session is required" };
    activeAgentManager.assertSession(input.sessionId);
    assertComputerControlEnabled(settings);
    const action = validateAction(input);
    if (action.type === "take_screenshot") {
      const capture = await liveModeService.capture(action.reason, true);
      return { ok: true, expiresAt: capture.expiresAt, reason: capture.reason };
    }
    if (settings.computerControl.showConfirmations && requiresConfirmation(action)) {
      const result = await dialog.showMessageBox(settingsWindow || overlay, {
        type: "warning", buttons: ["Cancel", "Allow once"], defaultId: 0, cancelId: 0,
        title: "Marjin wants to control your computer",
        message: `Allow ${action.type.replaceAll("_", " ")}?`,
        detail: "This is one validated action. Marjin cannot run arbitrary shell commands.",
      });
      if (result.response !== 1) return { ok: false, declined: true, error: "Action declined" };
    }
    return await executeWindowsAction(action);
  } catch (error) { return { ok: false, error: error.message }; }
});
async function synthesizeSelectedVoice(text, { voiceId, kokoroVoice, linnetVoice } = {}) {
  const engine = settings.voice.engine;
  if (engine === "cartesia" || engine === "speechify") {
    elevenLabsEngine?.stop(); cloudTTSEngine?.stop(); await kokoroEngine?.stop(); await linnetEngine?.stop();
    cloudTTSEngine = new CloudTTSEngine(engine, {
      apiKey: readSecret(engine),
      voiceId: engine === "cartesia" ? settings.voice.cartesiaVoiceId : settings.voice.speechifyVoiceId,
    });
    const audio = await cloudTTSEngine.synthesize(text);
    return { mime: "audio/mpeg", audio };
  }
  if (engine === "elevenlabs") {
    cloudTTSEngine?.stop(); kokoroEngine?.stop();
    linnetEngine?.stop();
    elevenLabsEngine?.stop();
    const apiKey = readSecret("elevenlabs");
    if (!apiKey) throw new Error("ElevenLabs API key is not configured. Add one under Settings → Voice & Speech, or switch to a local engine.");
    elevenLabsEngine = new ElevenLabsEngine({
      apiKey,
      voiceId: voiceId || settings.voice.voiceId,
      modelId: settings.voice.modelId,
      speed: settings.voice.speed,
    });
    const audio = await elevenLabsEngine.synthesize(text, { voiceId: voiceId || settings.voice.voiceId });
    return { mime: "audio/mpeg", audio };
  }

  elevenLabsEngine?.stop();
  if (engine === "linnet") {
    cloudTTSEngine?.stop(); elevenLabsEngine?.stop(); await kokoroEngine?.stop();
    linnetEngine ||= new LinnetEngine({
      modelDirectory: getLinnetModelInstaller().modelDirectory,
      binaryPath: getLinnetBinaryPath(),
      voice: settings.voice.linnetVoice || "linnet-en-m1",
    });
    linnetEngine.configure({ voice: linnetVoice || settings.voice.linnetVoice || "linnet-en-m1" });
    const audio = await linnetEngine.synthesizeToBuffer(text, { voice: linnetVoice || settings.voice.linnetVoice || "linnet-en-m1" });
    return { mime: "audio/wav", audio };
  }

  linnetEngine?.stop(); cloudTTSEngine?.stop(); elevenLabsEngine?.stop();
  kokoroEngine ||= new KokoroEngine({ modelPath: getKokoroModelInstaller().modelDirectory, voice: settings.voice.voice, speed: settings.voice.speed });
  await kokoroEngine.stop();
  kokoroEngine.configure({ voice: kokoroVoice || settings.voice.voice, speed: settings.voice.speed });
  const audio = await kokoroEngine.synthesizeToBuffer(text, {
    voice: kokoroVoice || settings.voice.voice,
    speed: settings.voice.speed,
  });
  return { mime: "audio/wav", audio };
}

ipcMain.handle("kokoro-model-status", async (_event) => {
  try {
    assertTrustedRenderer(_event.sender, [settingsWindow]);
    return { ok: true, ...(await getKokoroModelInstaller().inspect()) };
  } catch (error) { return { ok: false, error: error.message }; }
});

ipcMain.handle("kokoro-model-install", async (_event) => {
  try {
    assertTrustedRenderer(_event.sender, [settingsWindow]);
    if (kokoroInstallController) return { ok: false, error: "Kokoro installation is already running." };
    kokoroInstallController = new AbortController();
    const status = await getKokoroModelInstaller().install((progress) => {
      if (!_event.sender.isDestroyed()) _event.sender.send("kokoro-model-progress", progress);
    }, kokoroInstallController.signal);
    kokoroEngine?.dispose();
    kokoroEngine = null;
    return { ok: true, ...status };
  } catch (error) {
    return { ok: false, error: error.name === "AbortError" ? "Kokoro installation cancelled." : error.message };
  } finally { kokoroInstallController = null; }
});

ipcMain.handle("linnet-model-status", async (_event) => {
  try {
    assertTrustedRenderer(_event.sender, [settingsWindow]);
    const status = await getLinnetModelInstaller().inspect();
    return { ok: true, ...status, runtimeAvailable: fs.existsSync(getLinnetBinaryPath()) };
  } catch (error) { return { ok: false, error: error.message }; }
});

ipcMain.handle("linnet-model-install", async (_event) => {
  try {
    assertTrustedRenderer(_event.sender, [settingsWindow]);
    if (linnetInstallController) return { ok: false, error: "Linnet installation is already running." };
    linnetInstallController = new AbortController();
    const status = await getLinnetModelInstaller().install((progress) => {
      if (!_event.sender.isDestroyed()) _event.sender.send("linnet-model-progress", progress);
    }, linnetInstallController.signal);
    await linnetEngine?.dispose();
    linnetEngine = null;
    return { ok: true, ...status, runtimeAvailable: fs.existsSync(getLinnetBinaryPath()) };
  } catch (error) {
    return { ok: false, error: error.name === "AbortError" ? "Linnet installation cancelled." : error.message };
  } finally { linnetInstallController = null; }
});

ipcMain.handle("voice-stop", async () => {
  elevenLabsEngine?.stop(); cloudTTSEngine?.stop();
  await kokoroEngine?.stop();
  await linnetEngine?.stop();
  return { ok: true };
});

ipcMain.handle("voice-speak", async (_event, text) => {
  try {
    if (typeof text !== "string" || !text.trim()) return { ok: false, error: "Enter text to synthesize." };
    const result = await synthesizeSelectedVoice(text);
    return { ok: true, mime: result.mime, audio: result.audio.toString("base64") };
  } catch (error) {
    return { ok: false, error: error.name === "AbortError" ? "Speech was cancelled." : error.message };
  }
});

ipcMain.handle("elevenlabs-voices", async () => {
  try {
    const engine = new ElevenLabsEngine({ apiKey: readSecret("elevenlabs") });
    return { ok: true, voices: await engine.listVoices() };
  } catch (error) { return { ok: false, voices: [], error: error.message }; }
});

function effectiveSystemPrompt() {
  const presets = {
    none: "",
    concise: "Keep responses brief and direct. Prefer one to three short sentences unless the user asks for detail. When an error occurs, explain what failed and the likely reason without hiding it.",
    friendly: "Use a warm, personable, lightly playful tone when appropriate. Be attentive and natural without becoming verbose. When an error occurs, explain what failed and what the user can do next.",
    professional: "Use a clear, composed, professional tone. Structure complex answers logically and avoid slang. When an error occurs, state the failure and its cause plainly.",
    custom: String(settings.personalityPrompt || "").trim(),
  };
  const style = presets[settings.personalityPreset] || "";
  return [MARJIN_DEFAULT_SYSTEM_PROMPT, style].filter(Boolean).join("\n\n");
}

ipcMain.handle("submit-task", async (_event, message) => {
  const request = message && typeof message === "object" ? message : { message };
  const provider = activeAgentManager.snapshot().provider;
  const config = settings.providers[provider] || {};
  let session;
  try {
    session = activeAgentManager.beginTask(provider);
    sendAgentActivity({ type: "task", state: "started", message: "Working…" });
    const taskLiveEpoch = liveModeService?.state().epoch;
    let screenshot;
    if (request.includeScreenshot) {
      const capture = await liveModeService.capture("user_requested", true, session.signal);
      screenshot = {
        epoch: capture.epoch,
        data: fs.readFileSync(capture.file).toString("base64"),
        mimeType: "image/png",
      };
    }
    const result = await runAgentTask({
      message: request.message,
      provider,
      computerUse: Boolean(settings.computerControl.enabled),
      initialHistory: conversationMemory?.history() || [],
      complete: (prompt, context = {}) => {
        const liveState = liveModeService?.state() || { enabled: false, epoch: -1 };
        const validEpoch = liveState.enabled && liveState.epoch === taskLiveEpoch;
        if (!validEpoch) screenshot = null;
        const candidateImage = validEpoch ? (context.image || screenshot || undefined) : undefined;
        return complete(provider, config, readSecret(provider), prompt, {
          ...context,
          computerUse: Boolean(settings.computerControl.enabled),
          returnStructured: true,
          liveModeEnabled: validEpoch,
          image: candidateImage,
          signal: session.signal,
          systemInstruction: effectiveSystemPrompt(),
          history: context.history,
        });
      },
      signal: session.signal,
      assertSession: () => activeAgentManager.assertSession(session.id),
      onActivity: sendAgentActivity,
      onDiagnostic: (message) => sendAgentActivity({ type: "diagnostic", state: "blocked", message }),
      executeAction: async (action) => action.type === "take_screenshot"
        ? (() => {
          activeAgentManager.assertSession(session.id);
          assertComputerControlEnabled(settings);
          return liveModeService.capture(action.reason, true, session.signal).then((capture) => ({
            ...capture,
            image: {
              data: fs.readFileSync(capture.file).toString("base64"),
              mimeType: "image/png",
            },
          }));
        })()
        : (() => {
          activeAgentManager.assertSession(session.id);
          assertComputerControlEnabled(settings);
          return executeWindowsAction(action, { signal: session.signal });
        })(),
      confirmAction: async (action) => {
        if (!settings.computerControl.showConfirmations) return true;
        const response = await dialog.showMessageBox(settingsWindow || overlay, {
          type: "warning", buttons: ["Cancel", "Allow once"], defaultId: 0, cancelId: 0,
          title: "Confirm Marjin action", message: `Allow ${action.type.replaceAll("_", " ")}?`,
          detail: `${action.application || action.url || action.text || action.key || ""}\nThis permission applies to one action only.`,
        });
        return response.response === 1;
      },
    });
    const responseText = String(result.text || "");
    conversationMemory?.add(request.message, responseText, { successful: true });
    let speech;
    let speechMime;
    let voiceError;
    if (settings.autoSpeak && responseText) {
      try {
        const spoken = await synthesizeSelectedVoice(responseText);
        speech = spoken.audio.toString("base64");
        speechMime = spoken.mime;
      } catch (speechError) {
        voiceError = speechError.message;
        sendAgentActivity({
          type: "voice",
          state: "failed",
          message: `Voice output unavailable: ${speechError.message}`.slice(0, 240),
        });
      }
    }
    sendAgentActivity({ type: "task", state: "completed", message: "Ready" });
    return {
      ok: true,
      text: responseText,
      ...(speech ? { speech, mime: speechMime } : {}),
      risk: result.risk,
      voiceError,
      bounded: Boolean(result.bounded),
    };
  }
  catch (error) {
    const cancelled = error.name === "AbortError" || /no longer authorized|cancelled/i.test(error.message);
    sendAgentActivity({ type: "task", state: cancelled ? "cancelled" : "failed", message: cancelled ? "Task cancelled" : error.message });
    return { ok: false, error: cancelled ? "The task was cancelled." : error.message };
  }
  finally { if (session) activeAgentManager.finish(session.id); }
});
ipcMain.handle("voice-audition", async (_event, voice) => {
  const sample = "Good evening. I am Marjin, your personal assistant. How may I help you?";
  try {
    const result = await synthesizeSelectedVoice(sample, {
      kokoroVoice: settings.voice.engine === "kokoro" && typeof voice === "string" ? voice : undefined,
      linnetVoice: settings.voice.engine === "linnet" && typeof voice === "string" ? voice : undefined,
      voiceId: settings.voice.engine === "elevenlabs" && typeof voice === "string" && voice.trim() ? voice.trim() : settings.voice.voiceId,
    });
    return { ok: true, mime: result.mime, audio: result.audio.toString("base64") };
  } catch (error) {
    return { ok: false, error: error.name === "AbortError" ? "Voice audition was cancelled." : error.message };
  }
});
