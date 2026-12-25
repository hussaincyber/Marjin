const title = document.querySelector("#section-title");
const subtitle = document.querySelector("#section-subtitle");
const saveStatus = document.querySelector("#save-status");
const subtitles = {
  general: "Configure system behavior and startup preferences.",
  appearance: "Personalize the theme, pill, mascot, and interface colors.",
  codex: "Use the official Codex authentication boundary and reasoning settings.",
  openai: "Connect OpenAI API directly and choose compatible models.",
  gemini: "Connect Gemini separately from your Google account.",
  claude: "Configure Claude and its validated computer-use boundary.",
  openrouter: "Browse OpenRouter's current model catalogue and capabilities.",
  deepseek: "Connect DeepSeek API for chat and reasoning workflows.",
  ollama: "Discover local Ollama models and resource warnings.",
  elevenlabs: "Configure interruptible streaming voice output.",
  computer: "Allow only validated Windows computer actions.",
  live: "Control the strict screenshot permission boundary.",
  google: "Connect Google and synchronize supported settings across devices.",
};
let currentSettings = null;
let openRouterModels = [];
let currentAudio = null;
const kokoroVoices = [
  ["af", "Default · American female"], ["af_alloy", "Alloy · American female"], ["af_aoede", "Aoede · American female"], ["af_bella", "Bella · American female"], ["af_heart", "Heart · American female"], ["af_jessica", "Jessica · American female"], ["af_kore", "Kore · American female"], ["af_nicole", "Nicole · American female"], ["af_nova", "Nova · American female"], ["af_river", "River · American female"], ["af_sarah", "Sarah · American female"], ["af_sky", "Sky · American female"],
  ["am_adam", "Adam · American male"], ["am_echo", "Echo · American male"], ["am_eric", "Eric · American male"], ["am_fenrir", "Fenrir · American male"], ["am_liam", "Liam · American male"], ["am_michael", "Michael · American male"], ["am_onyx", "Onyx · American male"], ["am_puck", "Puck · American male"], ["am_santa", "Santa · American male"],
  ["bf_alice", "Alice · British female"], ["bf_emma", "Emma · British female"], ["bf_isabella", "Isabella · British female"], ["bf_lily", "Lily · British female"], ["bm_daniel", "Daniel · British male"], ["bm_fable", "Fable · British male"], ["bm_george", "George · British male"], ["bm_lewis", "Lewis · British male"],
  ["ef_dora", "Dora · Spanish female"], ["em_alex", "Alex · Spanish male"], ["em_santa", "Santa · Spanish male"], ["ff_siwis", "Siwis · French female"], ["hf_alpha", "Alpha · Hindi female"], ["hf_beta", "Beta · Hindi female"], ["hm_omega", "Omega · Hindi male"], ["hm_psi", "Psi · Hindi male"],
  ["if_sara", "Sara · Italian female"], ["im_nicola", "Nicola · Italian male"], ["jf_alpha", "Alpha · Japanese female"], ["jf_gongitsune", "Gongitsune · Japanese female"], ["jf_nezumi", "Nezumi · Japanese female"], ["jf_tebukuro", "Tebukuro · Japanese female"], ["jm_kumo", "Kumo · Japanese male"],
  ["pf_dora", "Dora · Brazilian Portuguese female"], ["pm_alex", "Alex · Brazilian Portuguese male"], ["pm_santa", "Santa · Brazilian Portuguese male"], ["zf_xiaobei", "Xiaobei · Chinese female"], ["zf_xiaoni", "Xiaoni · Chinese female"], ["zf_xiaoxiao", "Xiaoxiao · Chinese female"], ["zf_xiaoyi", "Xiaoyi · Chinese female"], ["zm_yunjian", "Yunjian · Chinese male"], ["zm_yunxi", "Yunxi · Chinese male"], ["zm_yunxia", "Yunxia · Chinese male"], ["zm_yunyang", "Yunyang · Chinese male"],
];
const modelDefaults = {
  openai: ["gpt-4o-mini", "gpt-4.1-mini"],
  anthropic: ["claude-sonnet-4-5", "claude-haiku-4-5"],
  deepseek: ["deepseek-chat", "deepseek-reasoner"],
  openrouter: [],
  ollama: [],
};

function setSection(name) {
  document.querySelectorAll(".nav").forEach((button) => button.classList.toggle("active", button.dataset.section === name));
  document.querySelectorAll(".settings-section").forEach((section) => section.classList.toggle("hidden", section.dataset.page !== name));
  title.textContent = name[0].toUpperCase() + name.slice(1);
  subtitle.textContent = subtitles[name] || "";
}

function applyAppearance(settings) {
  const root = document.documentElement;
  root.dataset.theme = settings.theme || "dark";
  root.style.setProperty("--accent", settings.accent || "#ff8510");
  root.style.setProperty("--surface", settings.primaryColor || "#0f1219");
  root.style.setProperty("--surface-2", settings.secondaryColor || "#171b25");
  root.style.setProperty("font-size", `${settings.fontSize || 100}%`);
}

function setSaved(message = "Saved locally") {
  saveStatus.textContent = message;
  window.clearTimeout(setSaved.timer);
  setSaved.timer = window.setTimeout(() => { saveStatus.textContent = "Saved locally"; }, 1800);
}

async function savePatch(patch) {
  const result = await window.marjin.saveSettings(patch);
  if (!result.ok) {
    saveStatus.textContent = result.reason === "shortcut_unavailable" ? "Shortcut unavailable" : "Could not save";
    return result;
  }
  currentSettings = result.settings;
  applyAppearance(currentSettings);
  setSaved();
  return result;
}

function setSwitchState(control) {
  control.closest(".switch")?.classList.toggle("is-disabled", control.disabled);
}

function bindSettingControls() {
  document.querySelectorAll("[data-setting]").forEach((control) => {
    const key = control.dataset.setting;
    const value = currentSettings[key];
    if (control.type === "checkbox") control.checked = Boolean(value);
    else if (value !== undefined) control.value = value;
    setSwitchState(control);
    control.addEventListener("change", async () => {
      const next = control.type === "checkbox" ? control.checked : control.value;
      await savePatch({ [key]: control.type === "range" ? Number(next) : next });
      setSwitchState(control);
      if (["theme", "accent", "primaryColor", "secondaryColor", "fontSize"].includes(key)) applyAppearance(currentSettings);
      updateOutputs();
    });
  });
}

function bindComputerControls() {
  document.querySelectorAll("[data-computer-setting]").forEach((control) => {
    const key = control.dataset.computerSetting;
    control.checked = Boolean(currentSettings.computerControl?.[key]);
    control.addEventListener("change", () => savePatch({ computerControl: { [key]: control.checked } }));
  });
}

 
function refreshSettingsControls(settings) {
  document.querySelectorAll("[data-setting]").forEach((control) => {
    const key = control.dataset.setting;
    if (!(key in settings)) return;
    if (control.type === "checkbox") control.checked = Boolean(settings[key]);
    else control.value = settings[key];
  });
  document.querySelectorAll("[data-computer-setting]").forEach((control) => {
    control.checked = Boolean(settings.computerControl?.[control.dataset.computerSetting]);
  });
  document.querySelectorAll("[data-model]").forEach((control) => {
    const model = settings.providers?.[control.dataset.model]?.model;
    if (typeof model === "string" && [...control.options].some((option) => option.value === model)) control.value = model;
  });
  const engine = document.querySelector("#tts-engine");
  if (engine && settings.voice?.engine && [...engine.options].some((option) => option.value === settings.voice.engine)) engine.value = settings.voice.engine;
  const kokoroVoice = document.querySelector("#kokoro-voice");
  if (kokoroVoice && settings.voice?.voice) kokoroVoice.value = settings.voice.voice;
  const linnetVoice = document.querySelector("#linnet-voice");
  if (linnetVoice && settings.voice?.linnetVoice) linnetVoice.value = settings.voice.linnetVoice;
  const voiceId = document.querySelector("#elevenlabs-voice-id");
  if (voiceId && typeof settings.voice?.voiceId === "string") voiceId.value = settings.voice.voiceId;
  const ollamaUrl = document.querySelector("#ollama-url");
  if (ollamaUrl && typeof settings.providers?.ollama?.baseUrl === "string") ollamaUrl.value = settings.providers.ollama.baseUrl;
  if (settings.provider) document.querySelector("#primary-provider").value = settings.provider;
  updateOutputs();
  updateOpenRouterCapability();
}

function updateOutputs() {
  for (const [key, output] of [["transparency", "transparency-output"], ["fontSize", "font-size-output"], ["pillScale", "pill-scale-output"], ["mascotScale", "mascot-scale-output"]]) {
    const input = document.querySelector(`[data-setting="${key}"]`);
    const target = document.querySelector(`#${output}`);
    if (input && target) target.textContent = `${input.value}%`;
  }
}

function syncColorInputs() {
  for (const input of document.querySelectorAll("[data-setting][type=color]")) {
    const text = document.querySelector(`[data-color-text="${input.dataset.setting}"]`);
    if (!text) continue;
    text.value = input.value;
    input.addEventListener("input", () => { text.value = input.value; });
  }
  for (const text of document.querySelectorAll("[data-color-text]")) {
    const color = document.querySelector(`[data-setting="${text.dataset.colorText}"][type=color]`);
    text.addEventListener("change", async () => {
      const value = text.value.trim();
      if (!/^#[0-9a-f]{6}$/i.test(value)) { text.setCustomValidity("Use a six-digit hexadecimal color, such as #ff8510"); text.reportValidity(); return; }
      text.setCustomValidity("");
      color.value = value;
      await savePatch({ [text.dataset.colorText]: value });
    });
  }
  document.querySelectorAll(".preset").forEach((button) => button.addEventListener("click", async () => {
    const value = button.dataset.color;
    document.querySelector("#accent").value = value;
    document.querySelector('[data-color-text="accent"]').value = value;
    await savePatch({ accent: value });
  }));
}

function updateModelSelect(provider, models, selected) {
  const select = document.querySelector(`[data-model="${provider}"]`);
  if (!select) return;
  const values = models.length ? models : modelDefaults[provider] || [];
  select.replaceChildren(...values.map((model) => {
    const id = model.id || model;
    const label = model.name || id;
    const caps = model.capabilities;
    const suffix = caps
      ? caps.computerUse ? " · [Computer Control]" : caps.tools ? " · [Tools]" : caps.vision ? " · [Vision]" : " · [Text]"
      : "";
    const option = new Option(`${label}${suffix}`, id);
    option.dataset.search = `${label} ${id} ${suffix}`.toLowerCase();
    option.dataset.capability = caps
      ? caps.computerUse ? "Compatible with Marjin computer control (tools + vision)" : caps.tools ? "Tool-capable (no vision metadata)" : caps.vision ? "Vision only (insufficient tool metadata)" : "Text conversation only"
      : "";
    option.selected = option.value === selected;
    return option;
  }));
  if (!select.value && values[0]) select.value = values[0].id || values[0];
  if (provider === "openrouter") updateOpenRouterCapability();
}

function updateOpenRouterCapability() {
  const target = document.querySelector("#openrouter-capability");
  const select = document.querySelector('[data-model="openrouter"]');
  if (!target || !select) return;
  const selected = select.selectedOptions?.[0];
  target.textContent = selected?.dataset?.capability || "";
}

function setProviderStatus(provider, text, kind = "") {
  const status = document.querySelector(`[data-status="${provider}"]`);
  if (!status) return;
  status.textContent = text;
  status.classList.toggle("connected", kind === "connected");
  status.classList.toggle("error", kind === "error");
}

function updateActiveAgent(state) {
  const selector = document.querySelector("#primary-provider");
  if (selector && state?.provider) selector.value = state.provider;
  document.querySelectorAll("[data-agent-status]").forEach((node) => {
    const provider = node.dataset.agentStatus;
    node.classList.toggle("active-agent", provider === state?.provider);
    if (provider === state?.provider) node.textContent = "Active AI brain · only provider receiving tasks";
  });
}

function setProviderConfig(provider, key, value) {
  return savePatch({ providers: { [provider]: { [key]: value } } });
}

async function refreshProvider(provider) {
  const result = await window.marjin.testProvider(provider);
  if (!result.ok) {
    setProviderStatus(provider, "Unavailable", "error");
    if (provider === "ollama") document.querySelector("#ollama-message").textContent = result.error;
    if (provider === "openrouter") document.querySelector("#openrouter-diagnostic").textContent = result.error || "OpenRouter connection failed.";
    return result;
  }
  setProviderStatus(provider, "Connected", "connected");
  if (provider === "ollama") document.querySelector("#ollama-message").textContent = result.message;
  if (provider === "openrouter") document.querySelector("#openrouter-diagnostic").textContent = result.message || "Authentication and model catalogue loaded. A real generation is verified when you send a prompt.";
  if (provider === "openrouter") openRouterModels = result.models || [];
  const config = currentSettings.providers[provider] || {};
  updateModelSelect(provider, result.models || [], config.model);
  return result;
}

function initializeProviders() {
  for (const provider of ["openai", "gemini", "anthropic", "openrouter", "deepseek", "ollama", "codex"]) {
    const config = currentSettings.providers[provider] || {};
    updateModelSelect(provider, [], config.model);
    if (config.keyConfigured) setProviderStatus(provider, "Key saved", "connected");
  }
  if (currentSettings.voice?.elevenLabsKeyConfigured) setProviderStatus("elevenlabs", "Key saved", "connected");
  document.querySelector("#primary-provider").value = currentSettings.provider;
  document.querySelector("#ollama-url").value = currentSettings.providers.ollama?.baseUrl || "http://127.0.0.1:11434";
  document.querySelector("#tts-engine").value = currentSettings.voice.engine || "elevenlabs";
  document.querySelector("#kokoro-voice").value = currentSettings.voice.voice || "bm_george";
  document.querySelector("#linnet-voice").value = currentSettings.voice.linnetVoice || "linnet-en-m1";
  document.querySelector("#elevenlabs-voice-id").value = currentSettings.voice.voiceId || "";
  updateActiveAgent({ provider: currentSettings.provider });
  updateOutputs();
}

function bindProviders() {
  document.querySelector("#primary-provider").addEventListener("change", async (event) => {
    const selector = event.target;
    const previous = currentSettings.provider;
    selector.disabled = true;
    const result = await window.marjin.switchActiveAgent(selector.value);
    selector.disabled = false;
    if (!result.ok) {
      selector.value = previous;
      saveStatus.textContent = result.cancelled ? "Active brain unchanged" : (result.error || "Could not switch active brain");
      return;
    }
    currentSettings.provider = result.activeAgent.provider;
    updateActiveAgent(result.activeAgent);
    setSaved("Active brain switched");
  });
  document.querySelector("#ollama-url").addEventListener("change", (event) => setProviderConfig("ollama", "baseUrl", event.target.value.trim()));
  document.querySelectorAll("[data-model]").forEach((select) => select.addEventListener("change", (event) => {
    setProviderConfig(event.target.dataset.model, "model", event.target.value);
    if (event.target.dataset.model === "openrouter") updateOpenRouterCapability();
  }));
  document.querySelectorAll("[data-reveal]").forEach((button) => button.addEventListener("click", () => {
    const input = document.querySelector(`[data-key="${button.dataset.reveal}"]`);
    input.type = input.type === "password" ? "text" : "password";
    button.textContent = input.type === "password" ? "Show" : "Hide";
  }));
  document.querySelectorAll("[data-save-key]").forEach((button) => button.addEventListener("click", async () => {
    const provider = button.dataset.saveKey;
    const input = document.querySelector(`[data-key="${provider}"]`);
    const result = await window.marjin.saveProviderKey(provider, input.value);
    if (!result.ok) { setProviderStatus(provider, result.error, "error"); return; }
    input.value = "";
    setProviderStatus(provider, "Key saved", "connected");
    setSaved("Key saved securely");
  }));
  document.querySelectorAll("[data-remove-key]").forEach((button) => button.addEventListener("click", async () => {
    const provider = button.dataset.removeKey;
    await window.marjin.removeProviderKey(provider);
    setProviderStatus(provider, "Not connected");
    setSaved("Key removed");
  }));
  document.querySelectorAll("[data-test-provider]").forEach((button) => button.addEventListener("click", async () => {
    const provider = button.dataset.testProvider;
    button.disabled = true;
    setProviderStatus(provider, "Checking…");
    await refreshProvider(provider);
    button.disabled = false;
  }));
  document.querySelector("#ollama-download").addEventListener("click", async () => {
    document.querySelector("#ollama-message").textContent = "Downloading Ollama installer…";
    const result = await window.marjin.downloadOllama();
    if (!result.ok) document.querySelector("#ollama-message").textContent = result.error;
  });
  document.querySelector("#openrouter-search").addEventListener("input", (event) => {
    const query = event.target.value.toLowerCase().trim();
    const select = document.querySelector('[data-model="openrouter"]');
    [...select.options].forEach((option) => { option.hidden = Boolean(query) && !option.dataset.search.includes(query); });
  });
  document.querySelector("#tts-engine").addEventListener("change", (event) => savePatch({ voice: { engine: event.target.value } }));
  document.querySelector("#kokoro-voice").addEventListener("change", (event) => savePatch({ voice: { voice: event.target.value } }));
  document.querySelector("#linnet-voice").addEventListener("change", (event) => savePatch({ voice: { linnetVoice: event.target.value } }));
  document.querySelector("#elevenlabs-voice-id").addEventListener("change", (event) => savePatch({ voice: { voiceId: event.target.value.trim() } }));
}

function playAudio(base64, mime) {
  currentAudio?.pause();
  currentAudio = new Audio(`data:${mime || "audio/mpeg"};base64,${base64}`);
  currentAudio.volume = Math.max(0, Math.min(1, Number(currentSettings.voice.volume || 100) / 100));
  currentAudio.play().catch(() => {});
}

function bindSpecialActions() {
  document.querySelector("#codex-refresh").addEventListener("click", async () => {
    const status = await window.marjin.codexStatus();
    document.querySelector("#codex-status").textContent = status.installed ? (status.authenticated ? `Connected · ${status.version}` : "Installed · sign-in required") : "Official Codex CLI not detected";
  });
  document.querySelector("#voice-test").addEventListener("click", async () => {
    const button = document.querySelector("#voice-test");
    button.disabled = true;
    document.querySelector("#voice-status").textContent = currentSettings.voice.engine === "kokoro" ? "Loading local Kokoro model…" : "Generating ElevenLabs audition…";
    try {
      const result = await window.marjin.voiceAudition();
      if (result.ok && result.audio) {
        playAudio(result.audio, result.mime);
        document.querySelector("#voice-status").textContent = currentSettings.voice.engine === "kokoro" ? "Playing Kokoro audition" : "Playing ElevenLabs audition";
      } else document.querySelector("#voice-status").textContent = result.error || "Voice test failed";
    } catch (error) {
      document.querySelector("#voice-status").textContent = error.message || "Voice test failed";
    } finally {
      button.disabled = false;
    }
  });
  const kokoroStatus = document.querySelector("#kokoro-model-status");
  const kokoroInstall = document.querySelector("#kokoro-install");
  const renderKokoroStatus = async () => {
    const result = await window.marjin.kokoroModelStatus();
    if (!result.ok) { kokoroStatus.textContent = result.error || "Could not inspect Kokoro model."; return; }
    kokoroStatus.textContent = result.installed
      ? `Ready · ${(result.bytes / 1024 / 1024).toFixed(1)} MB installed. Kokoro can run without an internet connection.`
      : `${result.state === "incomplete" ? "Incomplete installation" : "Not installed"} · approximately 120 MB required. Download once; speech runs locally afterward.`;
    kokoroInstall.textContent = result.installed ? "Verify / repair installation" : "Download & install";
  };
  renderKokoroStatus();
  kokoroInstall.addEventListener("click", async () => {
    kokoroInstall.disabled = true;
    kokoroStatus.textContent = "Preparing Kokoro 82M…";
    try {
      const result = await window.marjin.installKokoroModel();
      kokoroStatus.textContent = result.ok ? `Ready · ${(result.bytes / 1024 / 1024).toFixed(1)} MB installed. Kokoro can run offline.` : (result.error || "Kokoro installation failed.");
      if (result.ok) kokoroInstall.textContent = "Verify / repair installation";
    } catch (error) { kokoroStatus.textContent = error.message || "Kokoro installation failed."; }
    finally { kokoroInstall.disabled = false; }
  });
  window.marjin.onKokoroModelProgress((progress) => {
    const percent = progress.percent == null ? "" : ` ${progress.percent}%`;
    kokoroStatus.textContent = `Downloading ${progress.file}…${percent}`;
  });

  const linnetStatus = document.querySelector("#linnet-model-status");
  const linnetInstall = document.querySelector("#linnet-install");
  const linnetOption = [...document.querySelector("#tts-engine").options].find((option) => option.value === "linnet");
  const renderLinnetStatus = async () => {
    const result = await window.marjin.linnetModelStatus();
    if (!result.ok) { linnetStatus.textContent = result.error || "Could not inspect Linnet."; return; }
    if (!result.installed) {
      linnetStatus.textContent = `${result.state === "incomplete" ? "Incomplete installation" : "Not installed"} · 83 MB weights plus tokenizer and two voice files. Download once for offline synthesis.`;
    } else if (!result.runtimeAvailable) {
      linnetStatus.textContent = `Model ready · ${(result.bytes / 1024 / 1024).toFixed(1)} MB verified. The Rust sidecar is not built; run npm run build:linnet with Rust stable installed.`;
    } else {
      linnetStatus.textContent = `Ready · ${(result.bytes / 1024 / 1024).toFixed(1)} MB verified with SHA-256. Rust runtime is available; synthesis stays local.`;
    }
    linnetOption.disabled = !(result.installed && result.runtimeAvailable);
    linnetInstall.textContent = result.installed ? "Verify / repair installation" : "Download & install";
  };
  renderLinnetStatus();
  linnetInstall.addEventListener("click", async () => {
    linnetInstall.disabled = true;
    linnetStatus.textContent = "Preparing Linnet EN 35M…";
    try {
      const result = await window.marjin.installLinnetModel();
      linnetStatus.textContent = result.ok
        ? `Model ready · ${(result.bytes / 1024 / 1024).toFixed(1)} MB verified. ${result.runtimeAvailable ? "Rust runtime is available." : "Build the Rust sidecar with npm run build:linnet."}`
        : (result.error || "Linnet installation failed.");
      if (result.ok) linnetInstall.textContent = "Verify / repair installation";
      linnetOption.disabled = !(result.ok && result.runtimeAvailable);
    } catch (error) { linnetStatus.textContent = error.message || "Linnet installation failed."; }
    finally { linnetInstall.disabled = false; }
  });
  window.marjin.onLinnetModelProgress((progress) => {
    const percent = progress.percent == null ? "" : ` ${progress.percent}%`;
    linnetStatus.textContent = `Downloading ${progress.file}…${percent}`;
  });

  document.querySelector("#capture-test").addEventListener("click", async () => {
    const result = await window.marjin.captureScreenshot("user_requested");
    document.querySelector("#capture-status").textContent = result.ok ? "Authorized screenshot captured; it expires after six hours." : result.error;
  });
  window.marjin.onLiveModeState((state) => {
    const status = document.querySelector("#live-status");
    status.textContent = state.active ? "Capturing" : state.enabled ? "On" : "Off";
    status.classList.toggle("connected", Boolean(state.enabled));
  });
  window.marjin.onOllamaDownloadProgress((progress) => {
    document.querySelector("#ollama-message").textContent = progress.percent == null ? "Downloading Ollama installer…" : `Downloading Ollama installer… ${progress.percent}%`;
  });
}

const kokoroVoiceSelect = document.querySelector("#kokoro-voice");
if (kokoroVoiceSelect) {
  kokoroVoiceSelect.replaceChildren(...kokoroVoices.map(([id, label]) => new Option(label, id)));
}

document.querySelectorAll(".nav").forEach((button) => button.addEventListener("click", () => setSection(button.dataset.section)));
document.querySelector("#search").addEventListener("input", (event) => {
  const query = event.target.value.toLowerCase().trim();
  document.querySelectorAll(".nav[data-section]").forEach((button) => { button.hidden = Boolean(query) && !button.textContent.toLowerCase().includes(query); });
});

async function initialize() {
  currentSettings = await window.marjin.getSettings();
  currentSettings.providers ||= {};
  currentSettings.voice ||= { engine: "elevenlabs", voiceId: "", volume: 100 };
  currentSettings.computerControl ||= { enabled: false, showConfirmations: true };
  applyAppearance(currentSettings);
  bindSettingControls();
  bindComputerControls();
  syncColorInputs();
  initializeProviders();
  bindProviders();
  bindSpecialActions();
  const account = currentSettings.googleAccount;
  if (account) updateGoogleAccount(account);
  document.querySelector("#google-login").addEventListener("click", async () => {
    const button = document.querySelector("#google-login");
    button.disabled = true;
    button.textContent = "Opening Google…";
    try {
      const result = await window.marjin.googleSignIn();
      if (!result.ok) {
        button.textContent = "Sign in";
        document.querySelector("#google-sync-status").textContent = result.error || "Could not start Google sign-in.";
        button.disabled = false;
      } else {
        button.textContent = "Waiting for Google…";
        document.querySelector("#google-sync-status").textContent = "Complete sign-in in your browser.";
      }
    } catch (error) {
      button.textContent = "Sign in";
      button.disabled = false;
      document.querySelector("#google-sync-status").textContent = error.message || "Could not start Google sign-in.";
      document.querySelector("#google-sync-status").classList.add("error");
    }
  });
  document.querySelector("#google-login-secondary").addEventListener("click", () => document.querySelector("#google-login").click());
  document.querySelector("#google-sign-out").addEventListener("click", async () => {
    await window.marjin.googleSignOut();
    updateGoogleSyncState({ status: "disconnected", error: "" });
  });
  updateGoogleSyncState(currentSettings.googleSyncState || { status: currentSettings.googleAccount ? "syncing" : "disconnected" });
  window.marjin.getGoogleSyncState().then(updateGoogleSyncState).catch(() => {});
}

function updateGoogleAccount(account) {
  if (!account) {
    document.querySelector("#account-name").textContent = "Not signed in";
    document.querySelector("#account-email").textContent = "Connect with Google";
    document.querySelector("#google-account-heading").textContent = "Not connected";
    document.querySelector("#google-account-detail").textContent = "Settings sync is off until you connect Google.";
    document.querySelector("#google-login").textContent = "Sign in";
    document.querySelector("#google-login").disabled = false;
    document.querySelector("#google-login-secondary").disabled = false;
    document.querySelector("#avatar").style.backgroundImage = "";
    return;
  }
  document.querySelector("#account-name").textContent = account.name || "Google account";
  document.querySelector("#account-email").textContent = account.email || "";
  document.querySelector("#google-account-heading").textContent = account.name || "Google account";
  document.querySelector("#google-account-detail").textContent = account.email || "Connected";
  document.querySelector("#google-login").textContent = "Connected";
  document.querySelector("#google-login").disabled = true;
  document.querySelector("#google-login-secondary").disabled = true;
  document.querySelector("#avatar").style.backgroundImage = account.picture ? `url("${String(account.picture).replaceAll('"', "")}")` : "";
}
function updateGoogleSyncState(state = {}) {
  const node = document.querySelector("#google-sync-status");
  if (!node) return;
  const status = state.status || "disconnected";
  const labels = {
    disconnected: "Not connected",
    pending: "Settings changed · waiting to sync…",
    syncing: "Synchronizing settings…",
    synced: state.lastSyncedAt ? `Synced · ${new Date(state.lastSyncedAt).toLocaleTimeString()}` : "Settings synchronized",
    error: state.error || "Settings sync failed",
  };
  node.textContent = labels[status] || status;
  node.classList.toggle("error", status === "error");
  node.classList.toggle("connected", status === "synced");
}
window.marjin.onGoogleAccount(updateGoogleAccount);
window.marjin.onGoogleSyncState(updateGoogleSyncState);
window.marjin.onGoogleError((error) => {
  document.querySelector("#google-login").textContent = "Sign in";
  document.querySelector("#google-login").disabled = false;
  document.querySelector("#google-sync-status").textContent = error;
  document.querySelector("#google-sync-status").classList.add("error");
});
window.marjin.onSettingsUpdated((next) => {
  currentSettings = next;
  applyAppearance(next);
  refreshSettingsControls(next);
});
window.marjin.onActiveAgentState(updateActiveAgent);
initialize();
