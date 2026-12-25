(() => {
  "use strict";

  const SECTIONS = {
    general: { group: "Workspace", title: "General", subtitle: "Startup, notifications, Windows shortcuts, and the welcome tutorial." },
    appearance: { group: "Workspace", title: "Appearance", subtitle: "Theme, accent colors, pill scale, and motion — previewed live before you close Settings." },
    voice: { group: "Workspace", title: "Voice & Speech", subtitle: "Pick a speech engine, install local models, and audition voices with clear readiness feedback." },
    brains: { group: "AI brains", title: "AI Brains", subtitle: "One active brain receives every task. Connect providers, then switch them when you need to." },
    codex: { group: "AI brains", title: "Codex / ChatGPT", subtitle: "Use the official Codex CLI authentication boundary — Marjin never asks for passwords or browser cookies." },
    openai: { group: "AI brains", title: "OpenAI API", subtitle: "Connect OpenAI directly, test the key, and load the models available to your account." },
    gemini: { group: "AI brains", title: "Google Gemini", subtitle: "Connect Gemini API access separately from your Google account sign-in." },
    claude: { group: "AI brains", title: "Claude", subtitle: "Configure Anthropic Claude with Marjin's validated computer-use boundary." },
    openrouter: { group: "AI brains", title: "OpenRouter", subtitle: "Refresh the live catalogue, then filter models locally by name, ID, or capability." },
    deepseek: { group: "AI brains", title: "DeepSeek", subtitle: "Connect DeepSeek for chat and reasoning workflows." },
    ollama: { group: "AI brains", title: "Ollama", subtitle: "Discover installed local models and check memory warnings — nothing leaves this PC." },
    computer: { group: "Control & privacy", title: "Computer Control", subtitle: "Allow only validated Windows actions, with confirmations for sensitive steps." },
    live: { group: "Control & privacy", title: "Live Mode", subtitle: "Control the strict screenshot permission boundary and six-hour capture retention." },
    google: { group: "Control & privacy", title: "Account & Sync", subtitle: "Connect Google to sync supported preferences across devices through your private Drive app data folder." },
  };

  const DEFAULTS = {
    shortcut: "CommandOrControl+Space", stopShortcut: "Shift+Escape",
    launchOnStartup: false, notificationsEnabled: true, notifyEveryLaunch: false,
    theme: "dark", material: "solid", accent: "#ff8510", primaryColor: "#0f1219", secondaryColor: "#171b25",
    transparency: 100, fontSize: 100, pillScale: 100, mascotScale: 100,
    mascotAnimation: true, avatarStyle: "fire", customAvatarPath: "", personalityPreset: "none", personalityPrompt: "", reducedMotion: false, liveMode: false, autoSpeak: false,
    reasoningEffort: "medium",
  };
  const APPEARANCE_KEYS = new Set(["theme", "material", "accent", "primaryColor", "secondaryColor", "transparency", "fontSize", "pillScale", "mascotScale", "mascotAnimation", "avatarStyle", "reducedMotion"]);
  const HEX = /^#[0-9a-f]{6}$/i;
  const state = { settings: null, section: "general", ready: false, hooks: new Map(), saveTimer: 0 };

  const el = (selector, root = document) => root.querySelector(selector);
  const els = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const saveStatus = el("#save-status");
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function on(name, fn) {
    if (!state.hooks.has(name)) state.hooks.set(name, []);
    state.hooks.get(name).push(fn);
    return () => {
      const list = state.hooks.get(name) || [];
      const index = list.indexOf(fn);
      if (index >= 0) list.splice(index, 1);
    };
  }
  function emit(name, ...args) {
    for (const fn of [...(state.hooks.get(name) || [])]) {
      try { fn(...args); } catch (error) { console.error(`Settings hook "${name}" failed:`, error); }
    }
  }
  async function emitAsync(name, ...args) {
    for (const fn of [...(state.hooks.get(name) || [])]) {
      try { await fn(...args); } catch (error) { console.error(`Settings hook "${name}" failed:`, error); }
    }
  }

  function normalizeSettings(raw) {
    const settings = raw && typeof raw === "object" ? { ...raw } : {};
    for (const [key, value] of Object.entries(DEFAULTS)) {
      if (settings[key] === undefined || settings[key] === null) settings[key] = value;
    }
    settings.providers = settings.providers && typeof settings.providers === "object" ? { ...settings.providers } : {};
    settings.computerControl = { enabled: false, showConfirmations: true, ...(settings.computerControl || {}) };
    settings.voice = {
      engine: "elevenlabs", voiceId: "EXAVITQu4vr4xnSDxMaL", modelId: "eleven_multilingual_v2",
      voice: "bm_george", linnetVoice: "linnet-en-m1", speed: 0.95, volume: 100,
      ...(settings.voice || {}),
    };
    if (!["fire", "orb", "gemini", "custom"].includes(settings.avatarStyle)) settings.avatarStyle = "fire";
    if (!["none", "concise", "friendly", "professional", "custom"].includes(settings.personalityPreset)) settings.personalityPreset = "none";
    settings.personalityPrompt = String(settings.personalityPrompt || "").slice(0, 4000);
    if (!["dark", "light", "system"].includes(settings.theme)) settings.theme = DEFAULTS.theme;
    for (const key of ["transparency", "fontSize", "pillScale", "mascotScale"]) settings[key] = clamp(Number(settings[key]) || DEFAULTS[key], 50, 150);
    for (const key of ["accent", "primaryColor", "secondaryColor"]) if (!HEX.test(String(settings[key] || ""))) settings[key] = DEFAULTS[key];
    settings.voice.speed = clamp(Number(settings.voice.speed) || 0.95, 0.5, 2);
    settings.voice.volume = clamp(Number(settings.voice.volume ?? 100), 0, 100);
    if (!["elevenlabs", "kokoro", "linnet"].includes(settings.voice.engine)) settings.voice.engine = "elevenlabs";
    if (!["linnet-en-m1", "linnet-en-f1"].includes(settings.voice.linnetVoice)) settings.voice.linnetVoice = "linnet-en-m1";
    return settings;
  }

  function luminance(hex) {
    const value = parseInt(String(hex).slice(1), 16);
    const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((channel) => {
      const c = channel / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  }
  function readableOn(hex, threshold = 0.42) {
    if (!HEX.test(String(hex || ""))) return "#f4f6fb";
    return luminance(hex) > threshold ? "#101620" : "#f4f6fb";
  }

  function applyPreview(settings) {
    const preview = el("#pill-preview");
    if (!preview) return;
    const theme = ["dark", "light", "system"].includes(settings.theme) ? settings.theme : "dark";
    const systemLight = window.matchMedia?.("(prefers-color-scheme: light)").matches;
    const resolved = theme === "system" ? (systemLight ? "light" : "dark") : theme;
    const accent = HEX.test(String(settings.accent || "")) ? settings.accent : DEFAULTS.accent;
    const primary = HEX.test(String(settings.primaryColor || "")) ? settings.primaryColor : DEFAULTS.primaryColor;
    const secondary = HEX.test(String(settings.secondaryColor || "")) ? settings.secondaryColor : DEFAULTS.secondaryColor;
    preview.dataset.theme = resolved;
    preview.dataset.material = settings.material === "glass" ? "glass" : "solid";
    preview.dataset.avatar = ["fire", "orb", "gemini", "custom"].includes(settings.avatarStyle) ? settings.avatarStyle : "fire";
    const avatarAccent = settings.avatarStyle === "orb" ? "#638bff" : settings.avatarStyle === "gemini" ? "#9b83ff" : accent;
    preview.style.setProperty("--pv-avatar-accent", avatarAccent);
    preview.style.setProperty("--pv-font-scale", String(clamp(Number(settings.fontSize) || 100, 50, 150) / 100));
    preview.style.setProperty("--pv-pill-scale", String(clamp(Number(settings.pillScale) || 100, 50, 150) / 100));
    preview.style.setProperty("--pv-mascot-scale", String(clamp(Number(settings.mascotScale) || 100, 50, 150) / 100));
    preview.style.setProperty("--pv-accent", accent);
    preview.style.setProperty("--pv-primary", primary);
    preview.style.setProperty("--pv-secondary", secondary);
    preview.style.setProperty("--pv-primary-fg", readableOn(primary));
    preview.style.setProperty("--pv-secondary-fg", readableOn(secondary));
    preview.classList.toggle("reduced-motion", Boolean(settings.reducedMotion));
    preview.classList.toggle("mascot-static", settings.mascotAnimation === false);
    const label = el("#preview-theme-label");
    if (label) label.textContent = theme === "system" ? `System · ${resolved === "light" ? "Light" : "Dark"}` : (resolved === "light" ? "Light" : "Dark");
  }

  function syncPresetActive(accent) {
    const value = String(accent || "").toLowerCase();
    for (const button of els(".preset")) {
      const active = String(button.dataset.color || "").toLowerCase() === value;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    }
  }

  function applyAppearance(settings) {
    const root = document.documentElement;
    const theme = ["dark", "light", "system"].includes(settings.theme) ? settings.theme : "dark";
    root.dataset.theme = theme;
    root.dataset.material = settings.material === "glass" ? "glass" : "solid";
    const accent = HEX.test(String(settings.accent || "")) ? settings.accent : DEFAULTS.accent;
    root.style.setProperty("--accent", accent);
    root.style.setProperty("--accent-fg", readableOn(accent, 0.24));
    applyPreview({ ...settings, theme });
    syncPresetActive(accent);
  }

  function previewFromControls() {
    if (!state.settings) return;
    const preview = { ...state.settings };
    for (const control of els("[data-setting]")) {
      const key = control.dataset.setting;
      if (!APPEARANCE_KEYS.has(key)) continue;
      if (control.type === "checkbox") preview[key] = control.checked;
      else if (control.type === "radio") { if (control.checked) preview[key] = control.value; }
      else if (control.type === "range") preview[key] = Number(control.value);
      else preview[key] = control.value;
    }
    applyPreview(preview);
  }

  function updateOutputs() {
    const pairs = [["transparency", "transparency-output"], ["fontSize", "font-size-output"], ["pillScale", "pill-scale-output"], ["mascotScale", "mascot-scale-output"]];
    for (const [key, id] of pairs) {
      const input = el(`[data-setting="${key}"]`);
      const output = el(`#${id}`);
      if (input && output) output.textContent = `${input.value}%`;
    }
    const speed = el("#voice-speed");
    const speedOut = el("#voice-speed-output");
    if (speed && speedOut) speedOut.textContent = `${Number(speed.value).toFixed(2)}×`;
    const volume = el("#voice-volume");
    const volumeOut = el("#voice-volume-output");
    if (volume && volumeOut) volumeOut.textContent = `${volume.value}%`;
  }

  function clearSaveTimer() {
    if (state.saveTimer) window.clearTimeout(state.saveTimer);
    state.saveTimer = 0;
  }
  function setSaveState(text, className, timeout) {
    if (!saveStatus) return;
    clearSaveTimer();
    saveStatus.textContent = text;
    saveStatus.className = `save-state${className ? ` ${className}` : ""}`;
    if (timeout) state.saveTimer = window.setTimeout(() => {
      if (saveStatus.textContent === text) { saveStatus.textContent = "Saved locally"; saveStatus.className = "save-state"; }
    }, timeout);
  }
  function setSaveBusy() { setSaveState("Saving…", "is-busy", 0); }
  function setSaved(message = "Saved locally") { setSaveState(message, "is-saved", 1800); }
  function setSaveError(message) { setSaveState(message || "Could not save", "is-error", 0); }
  function setSaveNotice(message) { setSaveState(message, "", 2200); }

  async function savePatch(patch, options = {}) {
    setSaveBusy();
    let result;
    try {
      result = await window.marjin.saveSettings(patch);
    } catch (error) {
      const message = error?.message ? `Could not save: ${error.message}` : "Could not save changes";
      setSaveError(message);
      refreshSettingControls({ force: true });
      previewFromControls();
      return { ok: false, error: message };
    }
    if (!result || !result.ok) {
      const reasons = {
        shortcut_unavailable: "Open shortcut unavailable — kept the previous one",
        stop_shortcut_unavailable: "Stop shortcut unavailable — kept the previous one",
        use_active_agent_switch: "Use the active brain selector to change providers",
      };
      const message = reasons[result?.reason] || result?.error || "Could not save changes";
      setSaveError(message);
      refreshSettingControls({ force: true });
      previewFromControls();
      return result || { ok: false, error: message };
    }
    if (result.settings && typeof result.settings === "object") {
      adoptSettings(result.settings, { source: "save", force: true });
    } else {
      refreshSettingControls({ force: true });
      updateOutputs();
    }
    setSaved(options.message || "Saved locally");
    return result;
  }

  function adoptSettings(raw, meta = {}) {
    state.settings = normalizeSettings(raw);
    applyAppearance(state.settings);
    refreshSettingControls({ force: Boolean(meta.force) });
    emit("settings", state.settings, meta);
  }

  function ensureOption(select, value, labelFn) {
    const text = value == null ? "" : String(value);
    if (!Array.from(select.options).some((option) => option.value === text)) {
      select.add(new Option(labelFn ? labelFn(text) : text, text));
    }
  }
  function formatShortcut(value) {
    const labels = { CommandOrControl: "Ctrl", Control: "Ctrl", Command: "Cmd", Alt: "Alt", Shift: "Shift", Space: "Space", Escape: "Esc", EscapeKey: "Esc" };
    return String(value || "").split("+").map((part) => labels[part] || part).join(" + ");
  }
  function syncSwitch(control) {
    control.closest(".switch")?.classList.toggle("is-disabled", control.disabled);
  }

  function refreshSettingControls({ force = false } = {}) {
    const settings = state.settings;
    if (!settings) return;
    for (const control of els("[data-setting]")) {
      const key = control.dataset.setting;
      if (!(key in settings)) continue;
      const active = control === document.activeElement;
      if (!force && active && ["range", "text", "color", "url", "search"].includes(control.type)) continue;
      if (control.type === "checkbox") control.checked = Boolean(settings[key]);
      else if (control.type === "radio") control.checked = control.value === String(settings[key]);
      else if (control.tagName === "SELECT") {
        ensureOption(control, settings[key], /shortcut/i.test(key) ? formatShortcut : null);
        control.value = String(settings[key]);
      } else control.value = settings[key] ?? "";
      if (control.type === "checkbox") syncSwitch(control);
    }
    for (const control of els("[data-computer-setting]")) {
      control.checked = Boolean(settings.computerControl?.[control.dataset.computerSetting]);
      syncSwitch(control);
    }
    for (const text of els("[data-color-text]")) {
      if (!force && text === document.activeElement) continue;
      const color = el(`[data-setting="${text.dataset.colorText}"][type="color"]`);
      if (!color) continue;
      text.value = color.value;
      text.setCustomValidity("");
      text.removeAttribute("aria-invalid");
    }
    updateOutputs();
  }

  async function saveSettingControl(control) {
    const key = control.dataset.setting;
    let value;
    if (control.type === "checkbox") value = control.checked;
    else if (control.type === "range" || control.type === "number") value = Number(control.value);
    else value = control.value;
    if (APPEARANCE_KEYS.has(key)) previewFromControls();
    let message = "Saved locally";
    if (key === "autoSpeak") message = value ? "Auto-speak enabled" : "Auto-speak disabled";
    else if (key === "shortcut" || key === "stopShortcut") message = "Shortcut saved";
    else if (key === "launchOnStartup") message = value ? "Marjin will launch at startup" : "Startup launch off";
    else if (key === "liveMode") message = value ? "Live Mode enabled" : "Live Mode disabled";
    else if (key === "theme") message = "Theme updated";
    else if (key === "reasoningEffort") message = "Reasoning effort saved";
    else if (key === "notificationsEnabled") message = value ? "Notifications enabled" : "Notifications muted";
    await savePatch({ [key]: value }, { message });
  }

  function bindSettingControls() {
    for (const control of els("[data-setting]")) {
      if (control.type === "color") continue;
      if (control.type === "range") {
        control.addEventListener("input", () => {
          updateOutputs();
          if (APPEARANCE_KEYS.has(control.dataset.setting)) previewFromControls();
        });
        control.addEventListener("change", () => { saveSettingControl(control); });
      } else {
        control.addEventListener("change", () => { saveSettingControl(control); });
      }
    }
  }

  function bindColorControls() {
    for (const color of els("[data-setting][type=color]")) {
      const key = color.dataset.setting;
      const text = el(`[data-color-text="${key}"]`);
      color.addEventListener("input", () => {
        if (text) { text.value = color.value; text.setCustomValidity(""); text.removeAttribute("aria-invalid"); }
        previewFromControls();
      });
      color.addEventListener("change", async () => {
        if (text) { text.value = color.value; text.setCustomValidity(""); text.removeAttribute("aria-invalid"); }
        previewFromControls();
        await savePatch({ [key]: color.value }, { message: "Color saved" });
      });
    }
    for (const text of els("[data-color-text]")) {
      const key = text.dataset.colorText;
      const color = el(`[data-setting="${key}"][type="color"]`);
      if (!color) continue;
      const candidate = () => {
        const raw = text.value.trim().toLowerCase();
        return /^[0-9a-f]{6}$/.test(raw) ? `#${raw}` : raw;
      };
      const commit = async () => {
        const value = candidate();
        if (!HEX.test(value)) {
          text.setCustomValidity("Use a six-digit hexadecimal color, such as #ff8510");
          text.setAttribute("aria-invalid", "true");
          text.reportValidity();
          return false;
        }
        text.setCustomValidity("");
        text.removeAttribute("aria-invalid");
        text.value = value;
        color.value = value;
        previewFromControls();
        await savePatch({ [key]: value }, { message: "Color saved" });
        return true;
      };
      text.addEventListener("input", () => {
        const value = candidate();
        if (HEX.test(value)) {
          text.setCustomValidity("");
          text.removeAttribute("aria-invalid");
          color.value = value;
          previewFromControls();
        }
      });
      text.addEventListener("change", () => { commit(); });
      text.addEventListener("blur", () => {
        if (!HEX.test(candidate())) {
          text.value = color.value;
          text.setCustomValidity("");
          text.removeAttribute("aria-invalid");
        }
      });
    }
    for (const button of els(".preset")) {
      button.addEventListener("click", async () => {
        const value = String(button.dataset.color || "").toLowerCase();
        if (!HEX.test(value)) return;
        const color = el("#accent");
        const text = el('[data-color-text="accent"]');
        if (color) color.value = value;
        if (text) { text.value = value; text.setCustomValidity(""); text.removeAttribute("aria-invalid"); }
        previewFromControls();
        syncPresetActive(value);
        await savePatch({ accent: value }, { message: "Accent updated" });
      });
    }
    const reset = el("#reset-appearance");
    if (reset) reset.addEventListener("click", async () => {
      reset.disabled = true;
      await savePatch({ theme: DEFAULTS.theme, material: DEFAULTS.material, accent: DEFAULTS.accent, primaryColor: DEFAULTS.primaryColor, secondaryColor: DEFAULTS.secondaryColor, transparency: DEFAULTS.transparency, fontSize: DEFAULTS.fontSize, pillScale: DEFAULTS.pillScale, mascotScale: DEFAULTS.mascotScale, mascotAnimation: DEFAULTS.mascotAnimation, reducedMotion: DEFAULTS.reducedMotion }, { message: "Appearance reset" });
      reset.disabled = false;
    });
  }

  function setSection(name) {
    if (!SECTIONS[name]) name = "general";
    state.section = name;
    emit("navigate", name);
    for (const button of els(".nav[data-section]")) {
      const active = button.dataset.section === name;
      button.classList.toggle("active", active);
      if (active) {
        button.setAttribute("aria-current", "page");
        try { button.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch { /* ignore */ }
      } else button.removeAttribute("aria-current");
    }
    for (const page of els(".page[data-page]")) page.classList.toggle("hidden", page.dataset.page !== name);
    const meta = SECTIONS[name];
    const eyebrow = el("#page-eyebrow");
    const title = el("#section-title");
    const subtitle = el("#section-subtitle");
    if (eyebrow) eyebrow.textContent = meta.group;
    if (title) title.textContent = meta.title;
    if (subtitle) subtitle.textContent = meta.subtitle;
    const content = el("#content");
    if (content) content.scrollTop = 0;
    emit("section", name);
  }

  function bindShell() {
    for (const button of els(".nav[data-section]")) {
      if (!SECTIONS[button.dataset.section]) continue;
      button.addEventListener("click", () => setSection(button.dataset.section));
    }
  }

  function registerCoreListeners() {
    window.marjin.onSettingsUpdated?.((next) => {
      if (next && typeof next === "object") adoptSettings(next, { source: "event" });
    });
    window.marjin.onActiveAgentState?.((agent) => { emit("agent", agent); });
    const media = window.matchMedia?.("(prefers-color-scheme: light)");
    media?.addEventListener?.("change", () => {
      if (state.settings && state.settings.theme === "system") applyAppearance(state.settings);
    });
  }

  async function start() {
    bindShell();
    bindSettingControls();
    bindColorControls();
    registerCoreListeners();
    setSection("general");
    let loaded = null;
    try {
      loaded = await window.marjin.getSettings();
    } catch (error) {
      setSaveError(`Could not load settings: ${error?.message || "unknown error"}`);
    }
    adoptSettings(loaded || {}, { source: "init", force: true });
    state.ready = true;
    await emitAsync("ready", state.settings);
  }

  const api = {
    state, SECTIONS, DEFAULTS, HEX,
    on, emit, emitAsync, el, els, clamp,
    start, setSection, savePatch,
    acceptSettings: (next, meta = {}) => adoptSettings(next, { force: true, ...meta }),
    normalizeSettings, applyAppearance, previewFromControls, updateOutputs, refreshSettingControls,
    setSaved, setSaveError, setSaveNotice, setSaveBusy,
    ensureOption, formatShortcut, syncPresetActive,
  };
  window.MarjinSettings = api;
})();
