(() => {
  "use strict";

  const MS = window.MarjinSettings;
  if (!MS) return;
  const { el, els, state } = MS;
  const marjin = window.marjin;
  const settings = () => state.settings || {};
  const KEY_PROVIDERS = ["openai", "gemini", "anthropic", "openrouter", "deepseek"];
  const PROVIDER_ORDER = ["codex", "openai", "gemini", "anthropic", "openrouter", "deepseek", "ollama"];
  const SECTION_FOR = { codex: "codex", openai: "openai", gemini: "gemini", anthropic: "claude", openrouter: "openrouter", deepseek: "deepseek", ollama: "ollama" };
  const META = {
    codex: { label: "Codex / ChatGPT", short: "Codex", tag: "Official CLI", desc: "Use the official Codex CLI sign-in. No API key is stored.", logo: "openai" },
    openai: { label: "OpenAI API", short: "OpenAI", tag: "API key", desc: "GPT models with tool calling and vision where supported.", logo: "openai" },
    gemini: { label: "Google Gemini", short: "Gemini", tag: "API key", desc: "Balanced multimodal reasoning with computer use.", logo: "gemini" },
    anthropic: { label: "Claude", short: "Claude", tag: "API key", desc: "Claude models behind Marjin's validated tool-use boundary.", logo: "anthropic" },
    openrouter: { label: "OpenRouter", short: "OpenRouter", tag: "Catalogue", desc: "One key for a searchable catalogue of models.", logo: "openrouter" },
    deepseek: { label: "DeepSeek", short: "DeepSeek", tag: "API key", desc: "Chat and reasoning workflows through DeepSeek.", logo: "deepseek" },
    ollama: { label: "Ollama", short: "Ollama", tag: "On-device", desc: "Private local models discovered from your Ollama server.", logo: "ollama" },
  };
  const modelDefaults = {
    codex: ["default"],
    gemini: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.6-flash", "gemini-helium"],
    openai: ["gpt-4o-mini", "gpt-4.1-mini"],
    anthropic: ["claude-sonnet-4-5", "claude-haiku-4-5"],
    openrouter: [],
    deepseek: ["deepseek-v4-flash", "deepseek-v4-pro"],
    ollama: [],
  };
  const BADGE_CLASS = { connected: "connected", accent: "accent", warn: "warn", error: "error", checking: "checking", "": "" };
  const DOT_CLASS = { connected: "ok", accent: "accent", warn: "warn", error: "error", checking: "warn", "": "" };
  const health = {};
  const verifiedModels = {};
  let switching = false;
  let codexBusy = false;
  let ollamaBusy = false;

  /* ---------------- messages & health ---------------- */
  function msgNode(provider) {
    return el(`[data-provider-msg="${provider}"]`) || el(`#${provider}-message`) || null;
  }
  function setMsg(node, text, kind = "") {
    if (!node) return;
    node.classList.remove("error", "success", "working", "info");
    if (kind) node.classList.add(kind);
    node.textContent = text || "";
  }
  function setBusy(button, busy, busyText) {
    if (!button) return;
    if (busy) {
      if (!button.dataset.idleLabel) button.dataset.idleLabel = button.textContent.trim();
      button.disabled = true;
      if (busyText) button.textContent = busyText;
    } else {
      button.disabled = false;
      if (button.dataset.idleLabel) { button.textContent = button.dataset.idleLabel; delete button.dataset.idleLabel; }
    }
  }
  function capabilityText(caps) {
    if (!caps) return "";
    if (caps.computerUse) return "Compatible with Marjin computer control (tools + vision)";
    if (caps.tools) return "Tool-capable · no vision metadata, so computer control is not assumed";
    if (caps.vision) return "Vision only · insufficient tool metadata for computer control";
    return "Text conversation only";
  }
  function applyHealth(provider) {
    const entry = health[provider];
    if (!entry) return;
    for (const badge of els(`[data-status="${provider}"]`)) {
      badge.textContent = entry.label;
      badge.className = `status-badge${BADGE_CLASS[entry.kind] ? ` ${BADGE_CLASS[entry.kind]}` : ""}`;
      if (entry.detail) badge.title = entry.detail; else badge.removeAttribute("title");
    }
    for (const dot of els(`[data-nav-status="${provider}"]`)) {
      dot.className = `nav-dot${DOT_CLASS[entry.kind] ? ` ${DOT_CLASS[entry.kind]}` : ""}`;
    }
    for (const tileBadge of els(`[data-tile-status="${provider}"]`)) {
      tileBadge.textContent = entry.label;
      tileBadge.className = `status-badge${BADGE_CLASS[entry.kind] ? ` ${BADGE_CLASS[entry.kind]}` : ""}`;
    }
  }
  function setHealth(provider, { label, kind = "", detail = "" }) {
    health[provider] = { label, kind, detail };
    applyHealth(provider);
  }
  MS.setProviderHealth = setHealth;
  function providerMessage(provider) { return msgNode(provider); }

  /* ---------------- active brain ---------------- */
  function currentProvider() {
    return settings().provider || state.activeAgent?.provider || "gemini";
  }
  function activeModel(provider) {
    const agent = state.activeAgent;
    const agentModel = agent && agent.provider === provider ? agent.model : "";
    return settings().providers?.[provider]?.model || agentModel || "";
  }
  function updateTiles() {
    const provider = currentProvider();
    for (const tile of els("[data-provider-tile]")) {
      const id = tile.dataset.providerTile;
      const active = id === provider;
      tile.classList.toggle("is-active", active);
      tile.setAttribute("aria-pressed", active ? "true" : "false");
      const cta = el("[data-tile-cta]", tile);
      if (cta) cta.textContent = active ? "Active brain" : "Open settings →";
      const model = el("[data-tile-model]", tile);
      if (model) model.textContent = activeModel(id) || (id === "ollama" ? "No model selected" : "Default model");
    }
  }
  function updateActiveAgent() {
    const provider = META[currentProvider()] ? currentProvider() : "gemini";
    const meta = META[provider];
    const selector = el("#primary-provider");
    if (selector && document.activeElement !== selector) selector.value = provider;
    const logo = el("#active-brain-logo");
    if (logo) logo.src = `assets/logos/${meta.logo}.svg`;
    const name = el("#active-brain-name");
    if (name) name.textContent = meta.label;
    const desc = el("#active-brain-desc");
    if (desc) desc.textContent = meta.desc;
    const badge = el("#active-brain-model");
    if (badge) badge.textContent = activeModel(provider) || "Default model";
    for (const button of els("[data-make-active]")) {
      const active = button.dataset.makeActive === provider;
      button.classList.toggle("is-active", active);
      button.disabled = active || switching;
      button.textContent = active ? "Active brain" : "Set as active brain";
    }
    for (const node of els("[data-agent-status]")) {
      const active = node.dataset.agentStatus === provider;
      node.classList.toggle("active-agent", active);
      node.textContent = active
        ? "Active AI brain · only this provider receives tasks and runs computer control."
        : "Standby · only the active brain receives tasks.";
    }
    updateTiles();
  }
  async function switchActiveBrain(target) {
    if (!META[target]) return { ok: false, error: "Unknown provider." };
    const from = currentProvider();
    if (target === from) { updateActiveAgent(); return { ok: true }; }
    if (switching) return { ok: false, error: "A switch is already in progress." };
    switching = true;
    const selector = el("#primary-provider");
    if (selector) selector.disabled = true;
    updateActiveAgent();
    MS.setSaveBusy();
    let result;
    try {
      result = await marjin.switchActiveAgent(target);
    } catch (error) {
      result = { ok: false, error: error?.message || "Could not switch the active brain." };
    }
    switching = false;
    if (result?.ok) {
      const actual = result.activeAgent?.provider || target;
      if (result.activeAgent) state.activeAgent = { ...result.activeAgent };
      state.settings = MS.normalizeSettings({ ...settings(), provider: actual });
      if (selector) selector.value = actual;
      MS.setSaved("Active brain switched");
    } else {
      MS.setSaveNotice(result?.cancelled ? "Active brain unchanged" : (result?.error || "Could not switch the active brain"));
    }
    if (selector) selector.disabled = false;
    updateActiveAgent();
    return result;
  }

  /* ---------------- model selects ---------------- */
  function normalizeModels(provider, models, selected) {
    const fallback = provider === "ollama" ? [] : (modelDefaults[provider] || []);
    const source = Array.isArray(models) && models.length ? models : fallback;
    const list = [];
    const seen = new Set();
    for (const entry of source) {
      const id = typeof entry === "string" ? entry : entry?.id || entry?.name || "";
      if (!id || seen.has(id)) continue;
      seen.add(id);
      list.push(typeof entry === "string" ? { id, name: id } : { id, name: entry.name || id, capabilities: entry.capabilities });
    }
    return { list, selected: String(selected || "") };
  }
  function updateModelSelect(provider, models, selected) {
    const select = el(`[data-model="${provider}"]`);
    if (!select) return;
    const { list, selected: wanted } = normalizeModels(provider, models, selected);
    const options = [];
    if (wanted && provider !== "ollama" && !list.some((model) => model.id === wanted)) {
      options.push(new Option(list.length ? `${wanted} · saved, not in the current list` : wanted, wanted));
    }
    for (const model of list) {
      const caps = model.capabilities;
      const suffix = caps ? (caps.computerUse ? " · Computer Control" : caps.tools ? " · Tools" : caps.vision ? " · Vision" : " · Text") : "";
      const option = new Option(`${model.name}${suffix}`, model.id);
      const capWords = caps
        ? [caps.vision ? "vision" : "", caps.tools ? "tools tool calling" : "", caps.computerUse ? "computer use computeruse computer control" : ""].join(" ")
        : "text";
      option.dataset.search = `${model.name} ${model.id} ${suffix} ${capWords}`.toLowerCase();
      option.dataset.capability = capabilityText(caps);
      options.push(option);
    }
    if (!options.length) {
      const placeholder = new Option(provider === "ollama" ? "No local models reported" : "Connect to load models", "");
      placeholder.disabled = true;
      options.push(placeholder);
    }
    select.replaceChildren(...options);
    const target = list.length ? (wanted || list[0].id) : "";
    if (target && Array.from(select.options).some((option) => option.value === target)) select.value = target;
    if (provider === "openrouter") { applyOpenRouterFilter(); updateOpenRouterMeta(); }
  }
  function refreshModelSelects() {
    for (const select of els("[data-model]")) {
      const provider = select.dataset.model;
      updateModelSelect(provider, verifiedModels[provider] || [], settings().providers?.[provider]?.model || "");
    }
  }
  function refreshAllModels() {
    refreshModelSelects();
    updateActiveAgent();
  }

  /* ---------------- OpenRouter catalogue ---------------- */
  function updateOpenRouterMeta() {
    const target = el("#openrouter-capability");
    const select = el('[data-model="openrouter"]');
    if (!target || !select) return;
    const selected = select.selectedOptions?.[0];
    target.textContent = selected?.dataset?.capability || "";
  }
  function applyOpenRouterFilter() {
    const search = el("#openrouter-search");
    const select = el('[data-model="openrouter"]');
    const count = el("#openrouter-count");
    if (!search || !select || !count) return;
    const tokens = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    let visible = 0;
    let real = 0;
    for (const option of select.options) {
      if (!option.value) continue;
      real += 1;
      const haystack = option.dataset.search || option.textContent.toLowerCase();
      const match = tokens.every((token) => haystack.includes(token));
      option.hidden = !match;
      if (match) visible += 1;
    }
    if (!real) {
      count.textContent = verifiedModels.openrouter?.length ? "No models returned by OpenRouter." : "Connect with a key and refresh the catalogue to list models.";
    } else if (tokens.length) {
      count.textContent = `${visible} of ${real} model${real === 1 ? "" : "s"} match “${search.value.trim()}”${visible ? "" : " — clear the search to see all"}`;
    } else {
      count.textContent = `${real} model${real === 1 ? "" : "s"} available`;
    }
  }

  /* ---------------- Codex ---------------- */
  async function refreshCodex({ silent = false } = {}) {
    if (codexBusy) return null;
    codexBusy = true;
    const button = el("#codex-refresh");
    const statusNode = el("#codex-status");
    const msg = providerMessage("codex");
    if (button && !silent) setBusy(button, true, "Checking…");
    if (statusNode) statusNode.textContent = "Checking official Codex CLI…";
    setHealth("codex", { label: "Checking…", kind: "checking" });
    let status;
    try {
      status = await marjin.codexStatus();
    } catch (error) {
      status = { installed: false, authenticated: false, version: "", error: error?.message || "" };
    }
    codexBusy = false;
    if (button && !silent) setBusy(button, false);
    if (status?.installed && status?.authenticated) {
      const version = String(status.version || "").trim();
      setHealth("codex", { label: "Connected", kind: "connected", detail: version ? `Connected · ${version}` : "Signed in with Codex CLI" });
      if (statusNode) statusNode.textContent = version ? `Connected · ${version}` : "Installed and signed in";
      if (!silent) setMsg(msg, `Codex CLI is installed${version ? ` (${version})` : ""} and signed in.`, "success");
    } else if (status?.installed) {
      setHealth("codex", { label: "Sign-in needed", kind: "warn", detail: "Codex CLI is installed but not signed in." });
      if (statusNode) statusNode.textContent = "Installed · sign-in required";
      if (!silent) setMsg(msg, "Codex CLI is installed but not signed in. Run codex login in a terminal, then refresh.", "info");
    } else {
      setHealth("codex", { label: "Not detected", kind: "warn", detail: "Official Codex CLI was not found." });
      if (statusNode) statusNode.textContent = "Official Codex CLI not detected";
      if (!silent) setMsg(msg, "Codex CLI was not detected on PATH. Install the official Codex CLI and sign in there, then refresh.", "info");
    }
    return status;
  }

  /* ---------------- Ollama ---------------- */
  async function discoverOllama({ silent = false } = {}) {
    if (ollamaBusy) return null;
    ollamaBusy = true;
    const button = el('[data-test-provider="ollama"]');
    const msg = el("#ollama-message");
    if (button && !silent) setBusy(button, true, "Checking…");
    if (!silent) setMsg(msg, "Checking the local Ollama server…", "working");
    setHealth("ollama", { label: "Checking…", kind: "checking" });
    let result;
    try {
      result = await marjin.testProvider("ollama");
    } catch (error) {
      result = { ok: false, error: error?.message || "Could not reach Ollama." };
    }
    ollamaBusy = false;
    if (button && !silent) setBusy(button, false);
    if (!result?.ok) {
      const error = result?.error || "Could not reach the local Ollama server.";
      const url = settings().providers?.ollama?.baseUrl || "http://127.0.0.1:11434";
      if (silent) {
        setHealth("ollama", { label: "Not detected", kind: "warn", detail: error });
        setMsg(msg, `No Ollama server answered at ${url}. Start Ollama, or download it below, then choose Discover models.`, "info");
      } else {
        setHealth("ollama", { label: "Unavailable", kind: "error", detail: error });
        setMsg(msg, error, "error");
      }
      return result;
    }
    if (result.settings) MS.acceptSettings(result.settings, { source: "ollama" });
    const models = Array.isArray(result.models) ? result.models : [];
    verifiedModels.ollama = models;
    updateModelSelect("ollama", models, settings().providers?.ollama?.model || "");
    updateActiveAgent();
    const warning = result.warning || models.map((model) => model?.warning).find(Boolean) || "";
    if (models.length) {
      setHealth("ollama", { label: "Connected", kind: "connected", detail: result.message || "" });
      const text = `${result.message || `Connected · ${models.length} model${models.length === 1 ? "" : "s"} installed`}.`;
      setMsg(msg, warning ? `${text} ${warning}` : text, warning ? "info" : "success");
    } else {
      setHealth("ollama", { label: "No models", kind: "warn", detail: "Ollama is running but no models are installed." });
      setMsg(msg, "Ollama is running, but no models are installed. Run ollama pull <model> in a terminal, then discover again.", "info");
    }
    return result;
  }

  /* ---------------- keys & tests ---------------- */
  function resetReveal(provider) {
    const input = el(`[data-key="${provider}"]`);
    const reveal = el(`[data-reveal="${provider}"]`);
    if (input) input.type = "password";
    if (reveal) { reveal.textContent = "Show"; reveal.setAttribute("aria-label", `Show ${provider} API key`); }
  }
  function syncKeyFlag(provider, configured) {
    if (provider === "elevenlabs") {
      if (settings().voice) settings().voice.elevenLabsKeyConfigured = configured;
    } else if (settings().providers?.[provider]) {
      settings().providers[provider].keyConfigured = configured;
    }
  }
  async function saveKey(button) {
    const provider = button.dataset.saveKey;
    const input = el(`[data-key="${provider}"]`);
    const msg = providerMessage(provider);
    if (!input) return null;
    const value = input.value.trim();
    if (!value) {
      setMsg(msg, "Enter an API key first.", "error");
      input.focus();
      return null;
    }
    setBusy(button, true, "Saving…");
    setMsg(msg, "Saving the key in Windows secure storage…", "working");
    let result;
    try {
      result = await marjin.saveProviderKey(provider, value);
    } catch (error) {
      result = { ok: false, error: error?.message || "Could not save the key." };
    }
    setBusy(button, false);
    if (!result?.ok) {
      const error = result?.error || "Could not save the key.";
      setMsg(msg, error, "error");
      if (provider !== "elevenlabs") setHealth(provider, { label: "Key error", kind: "error", detail: error });
      return result;
    }
    input.value = "";
    resetReveal(provider);
    if (result.settings) MS.acceptSettings(result.settings, { source: "provider-key" });
    else syncKeyFlag(provider, true);
    setHealth(provider, { label: "Key saved", kind: "accent", detail: "Saved in Windows secure storage, not yet verified." });
    setMsg(msg, "Key saved securely. Test the connection to verify it and load available models.", "success");
    MS.setSaved("Key saved securely");
    MS.emit("provider-key-saved", provider);
    return result;
  }
  async function removeKey(button) {
    const provider = button.dataset.removeKey;
    const msg = providerMessage(provider);
    setBusy(button, true, "Removing…");
    let result;
    try {
      result = await marjin.removeProviderKey(provider);
    } catch (error) {
      result = { ok: false, error: error?.message || "Could not remove the key." };
    }
    setBusy(button, false);
    if (!result?.ok) {
      setMsg(msg, result?.error || "Could not remove the key.", "error");
      return result;
    }
    if (result.settings) MS.acceptSettings(result.settings, { source: "provider-key" });
    else syncKeyFlag(provider, false);
    verifiedModels[provider] = undefined;
    const input = el(`[data-key="${provider}"]`);
    if (input) { input.value = ""; resetReveal(provider); }
    setHealth(provider, { label: "Not connected", kind: "", detail: "" });
    setMsg(msg, "API key removed from this device.", "success");
    if (provider === "openrouter") {
      const diag = el("#openrouter-diagnostic");
      if (diag) { diag.textContent = "Connect with a key to load the live catalogue."; diag.classList.remove("error", "success"); }
    }
    refreshAllModels();
    MS.setSaved("Key removed");
    MS.emit("provider-key-removed", provider);
    return result;
  }
  async function testKeyProvider(provider, button) {
    const msg = providerMessage(provider);
    setBusy(button, true, "Testing…");
    setMsg(msg, "Testing the connection…", "working");
    setHealth(provider, { label: "Testing…", kind: "checking" });
    let result;
    try {
      result = await marjin.testProvider(provider);
    } catch (error) {
      result = { ok: false, error: error?.message || "Connection test failed." };
    }
    setBusy(button, false);
    if (!result?.ok) {
      const error = result?.error || "Connection test failed.";
      setHealth(provider, { label: "Connection failed", kind: "error", detail: error });
      setMsg(msg, error, "error");
      if (provider === "openrouter") {
        const diag = el("#openrouter-diagnostic");
        if (diag) { diag.textContent = error; diag.classList.add("error"); diag.classList.remove("success"); }
      }
      return result;
    }
    if (result.settings) MS.acceptSettings(result.settings, { source: "provider-test" });
    const models = Array.isArray(result.models) ? result.models : [];
    verifiedModels[provider] = models;
    setHealth(provider, { label: "Connected", kind: "connected", detail: result.message || "Connection verified." });
    setMsg(msg, result.message ? `${result.message}.` : "Connection verified.", "success");
    updateModelSelect(provider, models, settings().providers?.[provider]?.model || "");
    updateActiveAgent();
    if (provider === "openrouter") {
      const diag = el("#openrouter-diagnostic");
      if (diag) {
        diag.textContent = result.message
          ? `${result.message}. A real generation is verified when you send a prompt.`
          : "Authentication and model catalogue loaded. A real generation is verified when you send a prompt.";
        diag.className = "inline-message";
      }
    }
    return result;
  }
  async function loadOpenRouterCatalogue() {
    if (verifiedModels.openrouter) return;
    if (!settings().providers?.openrouter?.keyConfigured) return;
    let result;
    try {
      result = await marjin.getProviderModels("openrouter");
    } catch { return; }
    if (!result?.ok || !Array.isArray(result.models) || !result.models.length) return;
    verifiedModels.openrouter = result.models;
    updateModelSelect("openrouter", result.models, settings().providers?.openrouter?.model || "");
    const diag = el("#openrouter-diagnostic");
    if (diag && diag.textContent === "Connection diagnostics appear here.") {
      diag.textContent = `Loaded ${result.models.length} models from your OpenRouter catalogue. Refresh the catalogue to re-check the connection.`;
    }
  }

  /* ---------------- bindings ---------------- */
  function buildTiles() {
    const grid = el("#brains-grid");
    if (!grid) return;
    const nodes = [];
    for (const provider of PROVIDER_ORDER) {
      const meta = META[provider];
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "provider-tile";
      tile.dataset.providerTile = provider;
      tile.setAttribute("aria-pressed", "false");
      const top = document.createElement("span");
      top.className = "provider-tile-top";
      const logo = document.createElement("span");
      logo.className = "logo-tile";
      const img = document.createElement("img");
      img.src = `assets/logos/${meta.logo}.svg`;
      img.alt = "";
      logo.append(img);
      const title = document.createElement("span");
      title.className = "provider-tile-title";
      const name = document.createElement("b");
      name.textContent = meta.label;
      const tag = document.createElement("small");
      tag.textContent = meta.tag;
      title.append(name, tag);
      const badge = document.createElement("span");
      badge.className = "status-badge";
      badge.dataset.tileStatus = provider;
      badge.textContent = "Not connected";
      top.append(logo, title, badge);
      const desc = document.createElement("p");
      desc.textContent = meta.desc;
      const foot = document.createElement("span");
      foot.className = "provider-tile-foot";
      const model = document.createElement("span");
      model.className = "provider-tile-model";
      model.dataset.tileModel = "";
      const cta = document.createElement("span");
      cta.className = "provider-tile-cta";
      cta.dataset.tileCta = "";
      cta.textContent = "Open settings →";
      foot.append(model, cta);
      tile.append(top, desc, foot);
      tile.addEventListener("click", () => MS.setSection(SECTION_FOR[provider]));
      nodes.push(tile);
    }
    grid.replaceChildren(...nodes);
  }
  function bindProviders() {
    const selector = el("#primary-provider");
    selector?.addEventListener("change", async () => {
      const previous = currentProvider();
      selector.disabled = true;
      const result = await switchActiveBrain(selector.value);
      if (!result?.ok) selector.value = previous;
      selector.disabled = false;
    });
    for (const button of els("[data-make-active]")) {
      button.addEventListener("click", async () => {
        const target = button.dataset.makeActive;
        if (target === currentProvider() || switching) return;
        await switchActiveBrain(target);
      });
    }
    for (const select of els("[data-model]")) {
      select.addEventListener("change", async () => {
        const provider = select.dataset.model;
        const value = select.value;
        if (!value) return;
        const result = await MS.savePatch({ providers: { [provider]: { model: value } } }, { message: "Model saved" });
        if (!result?.ok) {
          select.value = settings().providers?.[provider]?.model || "";
          return;
        }
        updateActiveAgent();
      });
    }
    for (const button of els("[data-save-key]")) button.addEventListener("click", () => saveKey(button));
    for (const button of els("[data-remove-key]")) button.addEventListener("click", () => removeKey(button));
    for (const button of els("[data-test-provider]")) {
      if (button.dataset.testProvider === "ollama") continue;
      if (button.dataset.testProvider === "elevenlabs") continue;
      button.addEventListener("click", () => testKeyProvider(button.dataset.testProvider, button));
    }
    for (const button of els("[data-reveal]")) {
      button.addEventListener("click", () => {
        const provider = button.dataset.reveal;
        const input = el(`[data-key="${provider}"]`);
        if (!input) return;
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        button.textContent = show ? "Hide" : "Show";
        button.setAttribute("aria-label", `${show ? "Hide" : "Show"} ${provider} API key`);
      });
    }
    for (const input of els("[data-key]")) {
      input.addEventListener("keydown", (event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        const provider = input.dataset.key;
        const button = el(`[data-save-key="${provider}"]`);
        if (button) saveKey(button);
      });
    }
    el("#codex-refresh")?.addEventListener("click", () => refreshCodex());
    const statusNode = el("#codex-status");
    const connect = Object.assign(document.createElement("button"), { type: "button", textContent: "Connect ChatGPT Account", className: el("#codex-refresh")?.className || "" });
    connect.addEventListener("click", async () => {
      connect.disabled = true;
      const result = await marjin.codexLogin();
      connect.disabled = false;
      if (!result.ok) { if (statusNode) statusNode.textContent = result.error || "Could not launch Codex sign-in."; return; }
      if (statusNode) statusNode.textContent = result.message || "Complete sign-in in the new terminal window.";
      // Device/browser OAuth completes outside Marjin. Poll status without blocking the settings UI.
      for (let attempt = 0; attempt < 40; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 3000));
        const current = await refreshCodex({ silent: true });
        if (current?.authenticated) {
          if (statusNode) statusNode.textContent = "Codex connected. You can now select it as your active brain.";
          return;
        }
      }
      if (statusNode) statusNode.textContent = "Sign-in has not completed yet. Finish the Codex flow in the terminal, then choose Refresh status.";
    });
    el("#codex-refresh")?.after(connect);
    el('[data-test-provider="ollama"]')?.addEventListener("click", () => discoverOllama());
    const urlInput = el("#ollama-url");
    urlInput?.addEventListener("change", async () => {
      const previous = settings().providers?.ollama?.baseUrl || "http://127.0.0.1:11434";
      const raw = urlInput.value.trim();
      if (!raw || raw === previous) { urlInput.value = previous; return; }
      let valid = false;
      try {
        const parsed = new URL(raw);
        valid = (parsed.protocol === "http:" || parsed.protocol === "https:") && Boolean(parsed.hostname);
      } catch { valid = false; }
      if (!valid) {
        urlInput.value = previous;
        MS.setSaveError("Enter a valid server address, such as http://127.0.0.1:11434");
        return;
      }
      const result = await MS.savePatch({ providers: { ollama: { baseUrl: raw } } }, { message: "Ollama address saved" });
      if (!result?.ok) { urlInput.value = settings().providers?.ollama?.baseUrl || previous; return; }
      setMsg(el("#ollama-message"), "Server address saved. Choose Discover models to check it.", "info");
    });
    const download = el("#ollama-download");
    download?.addEventListener("click", async () => {
      if (download.disabled) return;
      setBusy(download, true, "Downloading…");
      const msg = el("#ollama-message");
      setMsg(msg, "Downloading the official Ollama installer…", "working");
      let result;
      try {
        result = await marjin.downloadOllama();
      } catch (error) {
        result = { ok: false, error: error?.message || "Ollama download failed." };
      }
      setBusy(download, false);
      if (result?.ok) {
        const file = String(result.file || "Ollama installer").split(/[\\/]/).pop();
        setMsg(msg, `Downloaded ${file} and opened the installer. Finish setup, then choose Discover models.`, "success");
      } else {
        setMsg(msg, result?.error || "Ollama download failed.", "error");
      }
    });
    marjin.onOllamaDownloadProgress?.((progress) => {
      const msg = el("#ollama-message");
      if (!msg) return;
      msg.className = "inline-message working";
      const received = Number(progress?.received || 0);
      msg.textContent = progress?.percent == null
        ? `Downloading Ollama installer… ${(received / 1048576).toFixed(1)} MB`
        : `Downloading Ollama installer… ${progress.percent}%`;
    });
    const search = el("#openrouter-search");
    search?.addEventListener("input", applyOpenRouterFilter);
    el('[data-model="openrouter"]')?.addEventListener("change", updateOpenRouterMeta);
  }

  /* ---------------- lifecycle ---------------- */
  function syncFromSettings() {
    const current = settings();
    const urlInput = el("#ollama-url");
    if (urlInput && document.activeElement !== urlInput) {
      urlInput.value = current.providers?.ollama?.baseUrl || "http://127.0.0.1:11434";
    }
    for (const provider of KEY_PROVIDERS) {
      const configured = Boolean(current.providers?.[provider]?.keyConfigured);
      const entry = health[provider];
      if (!entry) continue;
      if (configured && entry.kind === "") setHealth(provider, { label: "Key saved", kind: "accent", detail: "Saved in Windows secure storage, not yet verified." });
      if (!configured && (entry.kind === "accent" || entry.kind === "connected")) {
        verifiedModels[provider] = undefined;
        setHealth(provider, { label: "Not connected", kind: "", detail: "" });
      }
    }
    refreshAllModels();
  }
  function initializeBrains() {
    const current = settings();
    for (const provider of KEY_PROVIDERS) {
      const configured = Boolean(current.providers?.[provider]?.keyConfigured);
      setHealth(provider, configured
        ? { label: "Key saved", kind: "accent", detail: "Saved in Windows secure storage, not yet verified." }
        : { label: "Not connected", kind: "", detail: "" });
    }
    const urlInput = el("#ollama-url");
    if (urlInput) urlInput.value = current.providers?.ollama?.baseUrl || "http://127.0.0.1:11434";
    refreshModelSelects();
    updateActiveAgent();
    marjin.getActiveAgent?.().then((agent) => {
      if (agent && typeof agent === "object") state.activeAgent = agent;
      updateActiveAgent();
    }).catch(() => {});
    refreshCodex({ silent: true });
    discoverOllama({ silent: true });
    loadOpenRouterCatalogue();
  }

  buildTiles();
  bindProviders();
  MS.on("settings", syncFromSettings);
  MS.on("ready", initializeBrains);
  MS.on("agent", (agent) => {
    state.activeAgent = agent && typeof agent === "object" ? { ...(state.activeAgent || {}), ...agent } : state.activeAgent;
    updateActiveAgent();
  });
  MS.updateActiveAgent = updateActiveAgent;
  MS.switchActiveBrain = switchActiveBrain;
})();
