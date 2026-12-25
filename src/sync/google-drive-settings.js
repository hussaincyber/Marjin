const SETTINGS_FILE_NAME = "marjin-settings.json";
const GOOGLE_DRIVE_API = "https://www.googleapis.com/drive/v3/files";
const GOOGLE_DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3/files";
const PROVIDERS = ["codex", "gemini", "openai", "anthropic", "openrouter", "deepseek", "ollama"];
const VOICE_ENGINES = ["elevenlabs", "kokoro"];

function clampNumber(value, fallback, minimum, maximum) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(minimum, Math.min(maximum, number)) : fallback;
}

function sanitizeSyncableSettings(input = {}) {
  const output = {};
  for (const key of ["theme"]) {
    if (["dark", "light", "system"].includes(input[key])) output[key] = input[key];
  }
  if (["solid", "glass"].includes(input.material)) output.material = input.material;
  for (const key of ["accent", "primaryColor", "secondaryColor"]) {
    if (typeof input[key] === "string" && /^#[0-9a-f]{6}$/i.test(input[key])) output[key] = input[key];
  }
  for (const key of ["transparency", "fontSize", "pillScale", "mascotScale"]) {
    if (input[key] !== undefined) output[key] = clampNumber(input[key], 100, 50, 150);
  }
  for (const key of ["mascotAnimation", "reducedMotion", "autoSpeak"]) {
    if (typeof input[key] === "boolean") output[key] = input[key];
  }
  if (PROVIDERS.includes(input.provider)) output.provider = input.provider;
  if (typeof input.reasoningEffort === "string" && input.reasoningEffort.length <= 32) {
    output.reasoningEffort = input.reasoningEffort;
  }

  if (input.providers && typeof input.providers === "object") {
    output.providers = {};
    for (const provider of PROVIDERS) {
      const model = input.providers[provider]?.model;
      if (typeof model === "string" && model.length <= 200) output.providers[provider] = { model };
    }
  }

  if (input.voice && typeof input.voice === "object") {
    const voice = {};
    if (VOICE_ENGINES.includes(input.voice.engine)) voice.engine = input.voice.engine;
    for (const key of ["voice", "voiceId", "modelId"]) {
      if (typeof input.voice[key] === "string" && input.voice[key].length <= 120) voice[key] = input.voice[key];
    }
    if (input.voice.speed !== undefined) voice.speed = clampNumber(input.voice.speed, 0.95, 0.5, 2);
    if (input.voice.volume !== undefined) voice.volume = clampNumber(input.voice.volume, 100, 0, 100);
    output.voice = voice;
  }
  return output;
}

function applySyncedSettings(localSettings = {}, remoteSettings = {}) {
  const incoming = sanitizeSyncableSettings(remoteSettings);
  const merged = { ...localSettings, ...incoming };
  if (incoming.providers) {
    merged.providers = { ...(localSettings.providers || {}) };
    for (const [provider, config] of Object.entries(incoming.providers)) {
      merged.providers[provider] = { ...(merged.providers[provider] || {}), ...config };
    }
  }
  if (incoming.voice) merged.voice = { ...(localSettings.voice || {}), ...incoming.voice };
  return merged;
}

async function readError(response, fallback) {
  let body = {};
  try { body = await response.json(); } catch {}
  const error = new Error(body?.error?.message || body?.error_description || body?.message || `${fallback} (HTTP ${response.status})`);
  error.status = response.status;
  error.code = body?.error?.code || body?.code || "";
  return error;
}

class GoogleDriveSettingsStore {
  constructor(fetchImpl = (...args) => fetch(...args)) {
    this.fetch = fetchImpl;
  }

  async request(url, options, fallback) {
    const response = await this.fetch(url, options);
    if (!response.ok) throw await readError(response, fallback);
    return response;
  }

  authHeaders(accessToken) {
    if (!accessToken) throw new Error("Google account is not connected");
    return { Authorization: `Bearer ${accessToken}` };
  }

  async findFile(accessToken) {
    const query = `name='${SETTINGS_FILE_NAME}' and trashed=false`;
    const url = new URL(GOOGLE_DRIVE_API);
    url.searchParams.set("spaces", "appDataFolder");
    url.searchParams.set("q", query);
    url.searchParams.set("fields", "files(id,name,modifiedTime,version)");
    const response = await this.request(url.toString(), {
      headers: this.authHeaders(accessToken),
      signal: AbortSignal.timeout(20000),
    }, "Google Drive settings lookup failed");
    const body = await response.json();
    return body.files?.[0] || null;
  }

  async read(accessToken) {
    const file = await this.findFile(accessToken);
    if (!file) return null;
    const url = new URL(`${GOOGLE_DRIVE_API}/${encodeURIComponent(file.id)}`);
    url.searchParams.set("alt", "media");
    const response = await this.request(url.toString(), {
      headers: this.authHeaders(accessToken),
      signal: AbortSignal.timeout(20000),
    }, "Google Drive settings download failed");
    let document;
    try { document = await response.json(); }
    catch { throw new Error("The Marjin settings file in Google Drive is not valid JSON."); }
    if (document?.schemaVersion !== 1 || !document.settings || typeof document.settings !== "object") {
      throw new Error("The Marjin settings file in Google Drive has an unsupported format.");
    }
    return { fileId: file.id, document };
  }

  async write(accessToken, document, fileId = null) {
    const payload = JSON.stringify(document);
    if (fileId) {
      const url = new URL(`${GOOGLE_DRIVE_UPLOAD_API}/${encodeURIComponent(fileId)}`);
      url.searchParams.set("uploadType", "media");
      url.searchParams.set("fields", "id,name,modifiedTime,version");
      const response = await this.request(url.toString(), {
        method: "PATCH",
        headers: { ...this.authHeaders(accessToken), "Content-Type": "application/json; charset=utf-8" },
        body: payload,
        signal: AbortSignal.timeout(20000),
      }, "Google Drive settings upload failed");
      return response.json();
    }

    const boundary = `marjin_${require("node:crypto").randomBytes(12).toString("hex")}`;
    const metadata = JSON.stringify({ name: SETTINGS_FILE_NAME, parents: ["appDataFolder"], mimeType: "application/json" });
    const body = [
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}`,
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${payload}`,
      `--${boundary}--`,
      "",
    ].join("\r\n");
    const url = new URL(GOOGLE_DRIVE_UPLOAD_API);
    url.searchParams.set("uploadType", "multipart");
    url.searchParams.set("fields", "id,name,modifiedTime,version");
    const response = await this.request(url.toString(), {
      method: "POST",
      headers: { ...this.authHeaders(accessToken), "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
      signal: AbortSignal.timeout(20000),
    }, "Google Drive settings upload failed");
    return response.json();
  }
}

module.exports = {
  SETTINGS_FILE_NAME,
  sanitizeSyncableSettings,
  selectSyncableSettings: sanitizeSyncableSettings,
  applySyncedSettings,
  GoogleDriveSettingsStore,
};
