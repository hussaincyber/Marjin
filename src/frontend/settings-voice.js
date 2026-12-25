(() => {
  "use strict";

  const MS = window.MarjinSettings;
  if (!MS) return;
  const { el, els, state } = MS;
  const marjin = window.marjin;
  const settings = () => state.settings || {};
  const ENGINE_NAMES = { elevenlabs: "ElevenLabs", cartesia: "Cartesia", speechify: "Speechify", kokoro: "Kokoro 82M", linnet: "Linnet EN 35M" };
  const BADGE = { connected: "connected", accent: "accent", warn: "warn", error: "error", checking: "checking", "": "" };
  const KOKORO_VOICES = [
    ["af", "Default · American female"], ["af_alloy", "Alloy · American female"], ["af_aoede", "Aoede · American female"], ["af_bella", "Bella · American female"], ["af_heart", "Heart · American female"], ["af_jessica", "Jessica · American female"], ["af_kore", "Kore · American female"], ["af_nicole", "Nicole · American female"], ["af_nova", "Nova · American female"], ["af_river", "River · American female"], ["af_sarah", "Sarah · American female"], ["af_sky", "Sky · American female"],
    ["am_adam", "Adam · American male"], ["am_echo", "Echo · American male"], ["am_eric", "Eric · American male"], ["am_fenrir", "Fenrir · American male"], ["am_liam", "Liam · American male"], ["am_michael", "Michael · American male"], ["am_onyx", "Onyx · American male"], ["am_puck", "Puck · American male"], ["am_santa", "Santa · American male"],
    ["bf_alice", "Alice · British female"], ["bf_emma", "Emma · British female"], ["bf_isabella", "Isabella · British female"], ["bf_lily", "Lily · British female"], ["bm_daniel", "Daniel · British male"], ["bm_fable", "Fable · British male"], ["bm_george", "George · British male"], ["bm_lewis", "Lewis · British male"],
    ["ef_dora", "Dora · Spanish female"], ["em_alex", "Alex · Spanish male"], ["em_santa", "Santa · Spanish male"], ["ff_siwis", "Siwis · French female"], ["hf_alpha", "Alpha · Hindi female"], ["hf_beta", "Beta · Hindi female"], ["hm_omega", "Omega · Hindi male"], ["hm_psi", "Psi · Hindi male"],
    ["if_sara", "Sara · Italian female"], ["im_nicola", "Nicola · Italian male"], ["jf_alpha", "Alpha · Japanese female"], ["jf_gongitsune", "Gongitsune · Japanese female"], ["jf_nezumi", "Nezumi · Japanese female"], ["jf_tebukuro", "Tebukuro · Japanese female"], ["jm_kumo", "Kumo · Japanese male"],
    ["pf_dora", "Dora · Brazilian Portuguese female"], ["pm_alex", "Alex · Brazilian Portuguese male"], ["pm_santa", "Santa · Brazilian Portuguese male"], ["zf_xiaobei", "Xiaobei · Chinese female"], ["zf_xiaoni", "Xiaoni · Chinese female"], ["zf_xiaoxiao", "Xiaoxiao · Chinese female"], ["zf_xiaoyi", "Xiaoyi · Chinese female"], ["zm_yunjian", "Yunjian · Chinese male"], ["zm_yunxi", "Yunxi · Chinese male"], ["zm_yunxia", "Yunxia · Chinese male"], ["zm_yunyang", "Yunyang · Chinese male"],
  ].filter(([id]) => /^[ab][fm]_/.test(id));

  const voiceState = {
    cartesia: { ready: false, inspected: true, failed: false, error: "", label: "Key needed", kind: "warn", note: "Low-latency cloud speech synthesis.", reason: "Add a Cartesia API key in its panel." },
    speechify: { ready: false, inspected: true, failed: false, error: "", label: "Key needed", kind: "warn", note: "Natural cloud voices with streaming.", reason: "Add a Speechify API key in its panel." },
    elevenlabs: { ready: false, inspected: false, verified: false, failed: false, error: "", label: "Checking…", kind: "checking", note: "Studio-quality voices streamed from ElevenLabs.", reason: "" },
    kokoro: { ready: false, inspected: false, label: "Checking…", kind: "checking", note: "Runs offline on your CPU after a one-time model download.", reason: "" },
    linnet: { ready: false, inspected: false, label: "Checking…", kind: "checking", note: "Compact fp16 model with built-in male and female voices.", reason: "" },
  };
  let voiceReady = false;
  let voiceInitialized = false;
  let lastEngine = "";
  let playToken = 0;
  let currentAudio = null;
  let currentUrl = "";
  let kokoroInstalling = false;
  let linnetInstalling = false;

  /* ---------------- small DOM helpers ---------------- */
  function setBadge(node, info) {
    if (!node) return;
    node.textContent = info.label;
    node.className = `status-badge${BADGE[info.kind] ? ` ${BADGE[info.kind]}` : ""}`;
  }
  function setInline(node, text, kind = "") {
    if (!node) return;
    node.classList.remove("error", "success", "working", "info");
    if (kind) node.classList.add(kind);
    node.textContent = text || "";
  }
  function setBtnBusy(button, busy, busyText) {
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
  function setProgress(prefix, { percent = 0, active = false, indeterminate = false } = {}) {
    const bar = el(`#${prefix}-progress`);
    if (!bar) return;
    const unknown = Boolean(active && indeterminate);
    bar.classList.toggle("is-active", Boolean(active));
    bar.classList.toggle("is-indeterminate", unknown);
    const value = Math.max(0, Math.min(100, Number(percent) || 0));
    const span = bar.querySelector("span");
    if (span) span.style.width = unknown ? "35%" : `${value}%`;
    if (unknown) bar.removeAttribute("aria-valuenow");
    else bar.setAttribute("aria-valuenow", String(Math.round(value)));
  }
  function showCallout(engine, title, text) {
    const box = el("#voice-callout");
    if (!box) return;
    const signature = `${engine}|${title}|${text}`;
    if (box.dataset.signature === signature && !box.classList.contains("hidden")) return;
    const wrap = document.createElement("div");
    const strong = document.createElement("b");
    strong.textContent = title;
    const para = document.createElement("p");
    para.textContent = text;
    wrap.append(strong, para);
    box.replaceChildren(wrap);
    box.className = "callout callout-warn";
    box.dataset.engine = engine;
    box.dataset.signature = signature;
  }
  function clearCallout() {
    const box = el("#voice-callout");
    if (!box) return;
    box.classList.add("hidden");
    box.replaceChildren();
    delete box.dataset.engine;
    delete box.dataset.signature;
  }
  function setVoiceStatus(text, kind = "") { setInline(el("#voice-status"), text, kind); }
  function idleMessage(engine = settings().voice?.engine || "elevenlabs") {
    const info = voiceState[engine];
    if (info?.inspected && !info.ready) return `${ENGINE_NAMES[engine]} isn't ready yet — finish setup below before auditioning.`;
    const v = settings().voice || {};
    if (engine === "kokoro") return `Ready to audition Kokoro 82M with “${v.voice || "af_heart"}”.`;
    if (engine === "linnet") return `Ready to audition Linnet EN 35M with the ${v.linnetVoice === "linnet-en-f1" ? "female" : "male"} voice.`;
    if (engine === "cartesia") return `Ready to audition Cartesia voice ${v.cartesiaVoiceId || "default"}.`;
    if (engine === "speechify") return `Ready to audition Speechify voice ${v.speechifyVoiceId || "geffen_32"}.`;
    if (engine === "elevenlabs") return "Ready to audition ElevenLabs with your saved voice.";
    return "Ready to audition Kokoro 82M.";
  }

  /* ---------------- engine readiness ---------------- */
  function applyEngineCard(engine) {
    const info = voiceState[engine];
    const badge = el(`#engine-badge-${engine}`);
    setBadge(badge, info);
    const note = el(`#engine-note-${engine}`);
    if (note) note.textContent = info.note;
    el(`[data-engine-card="${engine}"]`)?.classList.toggle("is-unavailable", !info.ready);
    updateEngineSelection();
  }
  function updateEngineSelection() {
    const current = settings().voice?.engine || "kokoro";
    for (const radio of els("[data-engine-radio]")) radio.checked = radio.value === current;
    for (const panel of els("[data-engine-panel]")) panel.classList.toggle("is-current", panel.dataset.enginePanel === current);
    const info = voiceState[current];
    const box = el("#voice-callout");
    const shownFor = box?.dataset?.engine;
    if (info?.inspected && !info.ready) {
      showCallout(current, `${ENGINE_NAMES[current]} is selected, but it isn't ready`, info.reason || `Finish setting up ${ENGINE_NAMES[current]} below.`);
    } else if (shownFor) {
      clearCallout();
    }
    const dot = el("#nav-voice-dot");
    if (dot) {
      const kind = !info?.inspected ? "" : info.ready ? "ok" : info.kind === "error" ? "error" : "warn";
      dot.className = `nav-dot${kind ? ` ${kind}` : ""}`;
    }
  }
  function computeCloudEngine(provider) {
    const info = voiceState[provider];
    const configured = Boolean(settings().voice?.[provider === "cartesia" ? "cartesiaKeyConfigured" : "speechifyKeyConfigured"]);
    info.ready = configured && !info.failed;
    info.label = !configured ? "Key needed" : info.failed ? "Test failed" : "Key saved";
    info.kind = !configured ? "warn" : info.failed ? "error" : "accent";
    info.note = !configured ? `Add a ${ENGINE_NAMES[provider]} API key below.` : info.failed ? info.error : "Key stored securely. Test the connection before relying on this engine.";
    info.reason = !configured ? `Add and save a ${ENGINE_NAMES[provider]} API key first.` : info.failed ? info.error : "";
    applyEngineCard(provider);
    MS.setProviderHealth(provider, { label: !configured ? "Not connected" : info.failed ? "Connection failed" : "Key saved", kind: info.kind, detail: info.note });
  }

  function computeElevenLabs() {
    const info = voiceState.elevenlabs;
    const configured = Boolean(settings().voice?.elevenLabsKeyConfigured);
    if (!configured) {
      info.ready = false; info.verified = false; info.failed = false; info.error = "";
      info.label = "Key needed"; info.kind = "warn";
      info.note = "Add an ElevenLabs API key in the panel below to enable cloud voices.";
      info.reason = "Add and save an ElevenLabs API key in the ElevenLabs panel below, or choose a ready local engine.";
    } else if (info.failed) {
      info.ready = false; info.verified = false;
      info.label = "Test failed"; info.kind = "error";
      info.note = "The last connection test failed. Fix the API key and test again.";
      info.reason = `The last ElevenLabs connection test failed: ${info.error || "check the API key and network, then test again."}`;
    } else if (info.verified) {
      info.ready = true; info.label = "Ready"; info.kind = "connected";
      info.note = "Studio-quality voices streamed from ElevenLabs. Connection verified.";
      info.reason = "";
    } else {
      info.ready = true; info.label = "Key saved"; info.kind = "accent";
      info.note = "Key stored securely. Test the key to verify the connection and load voices.";
      info.reason = "";
    }
    info.inspected = true;
    MS.setProviderHealth("elevenlabs", {
      label: !configured ? "Not connected" : info.failed ? "Connection failed" : info.verified ? "Connected" : "Key saved",
      kind: !configured ? "" : info.failed ? "error" : info.verified ? "connected" : "accent",
      detail: info.failed ? info.error : (configured ? info.note : ""),
    });
    applyEngineCard("elevenlabs");
  }

  async function refreshKokoro({ quiet = false } = {}) {
    if (!quiet) {
      const info = voiceState.kokoro;
      info.label = "Checking…"; info.kind = "checking";
      setBadge(el("#kokoro-status-badge"), info);
      setInline(el("#kokoro-model-status"), "Checking local model files…");
      applyEngineCard("kokoro");
    }
    let result;
    try { result = await marjin.kokoroModelStatus(); }
    catch (error) { result = { ok: false, error: error?.message || "Could not inspect local Kokoro files." }; }
    applyKokoroStatus(result);
    return result;
  }
  function applyKokoroStatus(result) {
    const info = voiceState.kokoro;
    const status = el("#kokoro-model-status");
    const install = el("#kokoro-install");
    const panelBadge = el("#kokoro-status-badge");
    info.inspected = true;
    if (!result?.ok) {
      info.ready = false; info.label = "Status error"; info.kind = "error";
      info.note = "Local model files could not be inspected.";
      info.reason = result?.error || "Could not inspect local Kokoro files. Try Verify / repair installation.";
      setInline(status, info.reason, "error");
      if (install) install.textContent = "Download & install";
      setProgress("kokoro", { percent: 0, active: false });
    } else if (result.installed) {
      const mb = (Number(result.bytes || 0) / 1048576).toFixed(1);
      info.ready = true; info.label = "Ready"; info.kind = "connected";
      info.note = `Installed (${mb} MB) · 55 voices available offline.`;
      info.reason = "";
      setInline(status, `Ready · ${mb} MB verified. Kokoro can speak offline on this PC.`, "success");
      if (install) install.textContent = "Verify / repair installation";
      setProgress("kokoro", { percent: 100, active: false });
    } else {
      const incomplete = result.state === "incomplete";
      const missing = Array.isArray(result.missing) ? result.missing.length : 0;
      info.ready = false;
      info.label = incomplete ? "Incomplete" : "Not installed"; info.kind = "warn";
      info.note = incomplete
        ? "Installation is incomplete — repair the model files to enable offline speech."
        : "Download the one-time ~120 MB model to run Kokoro offline.";
      info.reason = incomplete
        ? `Kokoro's installation is incomplete${missing ? ` (${missing} file${missing === 1 ? "" : "s"} missing)` : ""}. Choose “Verify / repair installation” in the Kokoro panel to finish.`
        : "Kokoro 82M isn't installed yet. Choose “Download & install” in the Kokoro panel below (about 120 MB, one time).";
      setInline(status, incomplete
        ? `Incomplete installation${missing ? ` · ${missing} file${missing === 1 ? "" : "s"} missing` : ""}. Choose “Verify / repair installation” to finish.`
        : "Not installed · about 120 MB download required. Download once; speech runs locally afterward.", "info");
      if (install) install.textContent = incomplete ? "Verify / repair installation" : "Download & install";
      setProgress("kokoro", { percent: 0, active: false });
    }
    setBadge(panelBadge, info);
    applyEngineCard("kokoro");
  }
  async function installKokoro() {
    if (kokoroInstalling) return;
    kokoroInstalling = true;
    const install = el("#kokoro-install");
    const info = voiceState.kokoro;
    const status = el("#kokoro-model-status");
    const panelBadge = el("#kokoro-status-badge");
    if (install) { install.disabled = true; install.textContent = "Installing…"; }
    info.label = "Installing…"; info.kind = "checking";
    info.note = "Downloading and verifying local model files…";
    setBadge(panelBadge, info);
    applyEngineCard("kokoro");
    setInline(status, "Preparing Kokoro 82M…", "working");
    setProgress("kokoro", { percent: 0, active: true });
    let result;
    try { result = await marjin.installKokoroModel(); }
    catch (error) { result = { ok: false, error: error?.message || "Kokoro installation failed." }; }
    kokoroInstalling = false;
    if (result?.ok) {
      applyKokoroStatus(result);
      MS.setSaved("Kokoro 82M is ready");
    } else {
      info.ready = false; info.label = "Install failed"; info.kind = "error";
      info.note = "The last Kokoro installation attempt failed.";
      info.reason = result?.error || "Kokoro installation failed.";
      setBadge(panelBadge, info);
      setInline(status, info.reason, "error");
      setProgress("kokoro", { percent: 0, active: false });
      applyEngineCard("kokoro");
      MS.setSaveError("Kokoro installation failed");
      if (install) install.textContent = "Download & install";
    }
    if (install) install.disabled = false;
  }
  marjin.onKokoroModelProgress?.((progress) => {
    if (!kokoroInstalling) return;
    const raw = Number(progress?.percent);
    const percent = progress?.percent != null && Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : null;
    setProgress("kokoro", { percent: percent ?? 100, active: true, indeterminate: percent == null });
    setInline(el("#kokoro-model-status"), `Downloading ${progress?.file || "model files"}…${percent == null ? "" : ` ${percent}%`}`, "working");
  });

  async function refreshLinnet({ quiet = false } = {}) {
    if (!quiet) {
      const info = voiceState.linnet;
      info.label = "Checking…"; info.kind = "checking";
      setBadge(el("#linnet-status-badge"), info);
      setInline(el("#linnet-model-status"), "Checking local model files and runtime…");
      applyEngineCard("linnet");
    }
    let result;
    try { result = await marjin.linnetModelStatus(); }
    catch (error) { result = { ok: false, error: error?.message || "Could not inspect local Linnet files." }; }
    applyLinnetStatus(result);
    return result;
  }
  function applyLinnetStatus(result) {
    const info = voiceState.linnet;
    const status = el("#linnet-model-status");
    const install = el("#linnet-install");
    const panelBadge = el("#linnet-status-badge");
    info.inspected = true;
    if (!result?.ok) {
      info.ready = false; info.label = "Status error"; info.kind = "error";
      info.note = "Local model files could not be inspected.";
      info.reason = result?.error || "Could not inspect local Linnet files. Try Verify / repair installation.";
      setInline(status, info.reason, "error");
      if (install) install.textContent = "Download & install";
      setProgress("linnet", { percent: 0, active: false });
    } else if (result.installed && result.runtimeAvailable) {
      const mb = (Number(result.bytes || 0) / 1048576).toFixed(1);
      info.ready = true; info.label = "Ready"; info.kind = "connected";
      info.note = `Installed (${mb} MB) · Rust sidecar available.`;
      info.reason = "";
      setInline(status, `Ready · ${mb} MB verified with SHA-256. The Rust runtime is available; synthesis stays local.`, "success");
      if (install) install.textContent = "Verify / repair installation";
      setProgress("linnet", { percent: 100, active: false });
    } else if (result.installed) {
      const mb = (Number(result.bytes || 0) / 1048576).toFixed(1);
      info.ready = false; info.label = "Runtime missing"; info.kind = "warn";
      info.note = "Model files are installed, but the compiled Rust sidecar is missing.";
      info.reason = "Linnet's model files are installed, but the Rust sidecar isn't built. Run “npm run build:linnet” with Rust stable installed, then verify.";
      setInline(status, `Model files ready · ${mb} MB verified. Compiled Rust sidecar not found — run npm run build:linnet with Rust installed.`, "info");
      if (install) install.textContent = "Verify / repair installation";
      setProgress("linnet", { percent: 100, active: false });
    } else {
      const incomplete = result.state === "incomplete";
      const missing = Array.isArray(result.missing) ? result.missing.length : 0;
      info.ready = false;
      info.label = incomplete ? "Incomplete" : "Not installed"; info.kind = "warn";
      info.note = incomplete
        ? "Installation is incomplete — repair the model files to enable offline speech."
        : "Download the compact model and build the Rust runtime to run Linnet.";
      info.reason = incomplete
        ? `Linnet's installation is incomplete${missing ? ` (${missing} file${missing === 1 ? "" : "s"} missing or invalid)` : ""}. Choose “Verify / repair installation” in the Linnet panel to finish.`
        : "Linnet EN 35M isn't installed yet. Choose “Download & install” in the Linnet panel below (about 83 MB plus the Rust sidecar).";
      setInline(status, incomplete
        ? `Incomplete installation${missing ? ` · ${missing} file${missing === 1 ? "" : "s"} missing or invalid` : ""}. Choose “Verify / repair installation” to finish.`
        : "Not installed · about 83 MB of model files required, plus the compiled Rust sidecar. Download once for offline synthesis.", "info");
      if (install) install.textContent = incomplete ? "Verify / repair installation" : "Download & install";
      setProgress("linnet", { percent: 0, active: false });
    }
    setBadge(panelBadge, info);
    applyEngineCard("linnet");
  }
  async function installLinnet() {
    if (linnetInstalling) return;
    linnetInstalling = true;
    const install = el("#linnet-install");
    const info = voiceState.linnet;
    const status = el("#linnet-model-status");
    const panelBadge = el("#linnet-status-badge");
    if (install) { install.disabled = true; install.textContent = "Installing…"; }
    info.label = "Installing…"; info.kind = "checking";
    info.note = "Downloading and verifying Linnet model files…";
    setBadge(panelBadge, info);
    applyEngineCard("linnet");
    setInline(status, "Preparing Linnet EN 35M…", "working");
    setProgress("linnet", { percent: 0, active: true });
    let result;
    try { result = await marjin.installLinnetModel(); }
    catch (error) { result = { ok: false, error: error?.message || "Linnet installation failed." }; }
    linnetInstalling = false;
    if (result?.ok) {
      applyLinnetStatus(result);
      if (result.installed && result.runtimeAvailable) MS.setSaved("Linnet EN 35M is ready");
      else if (result.installed) MS.setSaveNotice("Model files installed · Rust sidecar still needed");
      else MS.setSaved("Linnet installation finished");
    } else {
      info.ready = false; info.label = "Install failed"; info.kind = "error";
      info.note = "The last Linnet installation attempt failed.";
      info.reason = result?.error || "Linnet installation failed.";
      setBadge(panelBadge, info);
      setInline(status, info.reason, "error");
      setProgress("linnet", { percent: 0, active: false });
      applyEngineCard("linnet");
      MS.setSaveError("Linnet installation failed");
      if (install) install.textContent = "Download & install";
    }
    if (install) install.disabled = false;
  }
  marjin.onLinnetModelProgress?.((progress) => {
    if (!linnetInstalling) return;
    const raw = Number(progress?.percent);
    const percent = progress?.percent != null && Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : null;
    setProgress("linnet", { percent: percent ?? 100, active: true, indeterminate: percent == null });
    setInline(el("#linnet-model-status"), `Downloading ${progress?.file || "model files"}…${percent == null ? "" : ` ${percent}%`}`, "working");
  });

  /* ---------------- audition playback ---------------- */
  function releaseAudio() {
    const audio = currentAudio;
    currentAudio = null;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      try { audio.pause(); } catch { /* ignore */ }
      try { audio.removeAttribute("src"); audio.load(); } catch { /* ignore */ }
    }
    if (currentUrl) {
      try { URL.revokeObjectURL(currentUrl); } catch { /* ignore */ }
      currentUrl = "";
    }
  }
  function setIdleAuditionUi(label = "Audition voice") {
    const test = el("#voice-test");
    if (test) test.disabled = false;
    const text = el("#voice-test-label");
    if (text) text.textContent = label;
    el("#voice-test-stop")?.classList.add("hidden");
  }
  function stopAudition({ silent = true, message = "" } = {}) {
    playToken += 1;
    releaseAudio();
    setIdleAuditionUi();
    if (message) setVoiceStatus(message, "");
    else if (silent) setVoiceStatus(idleMessage(), "");
  }
  async function audition() {
    const engine = settings().voice?.engine || "elevenlabs";
    const name = ENGINE_NAMES[engine];
    const info = voiceState[engine];
    if (!info?.ready) {
      showCallout(engine, `${name} isn't ready`, info?.reason || `Set up ${name} below before auditioning.`);
      setVoiceStatus(`Cannot audition: ${info?.reason || `${name} isn't ready yet.`}`, "error");
      return;
    }
    const token = ++playToken;
    releaseAudio();
    const test = el("#voice-test");
    const stop = el("#voice-test-stop");
    const label = el("#voice-test-label");
    if (test) test.disabled = true;
    if (label) label.textContent = "Synthesizing…";
    stop?.classList.add("hidden");
    setVoiceStatus(`Synthesizing with ${name}${engine === "kokoro" ? " (the first run may take a few seconds)" : ""}…`, "working");
    const voice = settings().voice || {};
    const arg = engine === "kokoro" ? voice.voice : engine === "linnet" ? voice.linnetVoice : engine === "elevenlabs" ? voice.voiceId : undefined;
    let result;
    try { result = await marjin.voiceAudition(arg); }
    catch (error) { result = { ok: false, error: error?.message || "Voice audition failed." }; }
    if (token !== playToken) return;
    if (!result?.ok || !result.audio) {
      const error = result?.error || "Voice audition failed.";
      setVoiceStatus(error, "error");
      setIdleAuditionUi();
      if (engine === "kokoro") refreshKokoro({ quiet: true });
      else if (engine === "linnet") refreshLinnet({ quiet: true });
      else if (/not configured/i.test(error)) {
        info.verified = false; info.failed = true; info.error = error;
        computeElevenLabs();
      } else if (/auth|key|unauthor|forbidden|401|403/i.test(error)) {
        info.verified = false; info.failed = true; info.error = error;
        computeElevenLabs();
      }
      return;
    }
    try {
      const bytes = Uint8Array.from(atob(result.audio), (char) => char.charCodeAt(0));
      const blob = new Blob([bytes], { type: result.mime || "audio/mpeg" });
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      currentAudio = audio;
      currentUrl = url;
      audio.volume = Math.max(0, Math.min(1, Number(voice.volume ?? 100) / 100));
      audio.onended = () => {
        if (token !== playToken) return;
        releaseAudio();
        setIdleAuditionUi();
        setVoiceStatus(`Finished playing the ${name} audition.`, "success");
      };
      audio.onerror = () => {
        if (token !== playToken) return;
        releaseAudio();
        setIdleAuditionUi();
        const mediaError = audio.error;
        setVoiceStatus(`Playback failed${mediaError?.code ? ` (media error ${mediaError.code})` : ""} — check the Windows output device and returned audio format.`, "error");
      };
      await audio.play();
    } catch (error) {
      if (token !== playToken) return;
      releaseAudio();
      setIdleAuditionUi();
      setVoiceStatus(`Playback failed: ${error?.message || "the audio could not be played."}`, "error");
      return;
    }
    if (token !== playToken) return;
    if (label) label.textContent = "Auditioning…";
    stop?.classList.remove("hidden");
    setVoiceStatus(`Playing the ${name} audition…`, "success");
  }

  /* ---------------- ElevenLabs controls ---------------- */
  async function testElevenLabs() {
    const button = el('[data-test-provider="elevenlabs"]');
    const msg = el("#elevenlabs-message");
    const info = voiceState.elevenlabs;
    if (!settings().voice?.elevenLabsKeyConfigured) {
      setInline(msg, "Save an ElevenLabs API key first, then test the connection.", "error");
      el("#key-elevenlabs")?.focus();
      return;
    }
    if (button?.disabled) return;
    setBtnBusy(button, true, "Testing…");
    setInline(msg, "Testing ElevenLabs authentication…", "working");
    MS.setProviderHealth("elevenlabs", { label: "Testing…", kind: "checking" });
    let result;
    try { result = await marjin.testProvider("elevenlabs"); }
    catch (error) { result = { ok: false, error: error?.message || "Connection test failed." }; }
    setBtnBusy(button, false);
    if (result?.ok) {
      info.verified = true; info.failed = false; info.error = "";
      if (result.settings) MS.acceptSettings(result.settings, { source: "elevenlabs-test" });
      computeElevenLabs();
      setInline(msg, result.message ? `${result.message}.` : "Connected · ElevenLabs API is reachable.", "success");
      MS.setSaved("ElevenLabs connection verified");
    } else {
      const error = result?.error || "Connection test failed.";
      info.verified = false; info.failed = true; info.error = error;
      computeElevenLabs();
      setInline(msg, error, "error");
    }
  }
  async function fetchElevenLabsVoices() {
    const button = el("#elevenlabs-fetch-voices");
    const msg = el("#elevenlabs-voices-message");
    const wrap = el("#elevenlabs-voice-select-wrap");
    const select = el("#elevenlabs-voice-select");
    if (button?.disabled) return;
    if (!settings().voice?.elevenLabsKeyConfigured) {
      setInline(msg, "Save an ElevenLabs API key first, then load available voices.", "error");
      el("#key-elevenlabs")?.focus();
      return;
    }
    setBtnBusy(button, true, "Loading…");
    setInline(msg, "Loading voices from ElevenLabs…", "working");
    let result;
    try { result = await marjin.elevenLabsVoices(); }
    catch (error) { result = { ok: false, voices: [], error: error?.message || "Could not load ElevenLabs voices." }; }
    setBtnBusy(button, false);
    if (!result?.ok) {
      setInline(msg, result?.error || "Could not load ElevenLabs voices. Check the API key and network, then try again.", "error");
      return;
    }
    const voices = Array.isArray(result.voices) ? result.voices.filter((voice) => voice && voice.id) : [];
    if (!voices.length) {
      setInline(msg, "ElevenLabs returned no voices for this account. The default voice ID still works.", "info");
      return;
    }
    if (wrap && select) {
      const saved = settings().voice?.voiceId || "";
      const options = voices.map((voice) => new Option(voice.name ? `${voice.name} · ${voice.id}` : voice.id, voice.id));
      if (!options.some((option) => option.value === saved)) {
        const placeholder = new Option("Choose a voice…", "");
        placeholder.disabled = true;
        options.unshift(placeholder);
      }
      select.replaceChildren(...options);
      select.value = options.some((option) => option.value === saved) ? saved : "";
      wrap.classList.remove("hidden");
    }
    setInline(msg, `Loaded ${voices.length} voice${voices.length === 1 ? "" : "s"}. Choose one to use it, or keep a custom voice ID.`, "success");
  }
  async function saveElevenLabsVoiceId(event) {
    const input = event?.target || el("#elevenlabs-voice-id");
    const msg = el("#elevenlabs-message");
    const saved = settings().voice?.voiceId || "";
    if (!input) return;
    const value = input.value.trim();
    if (!value) {
      input.value = saved;
      setInline(msg, "Voice ID cannot be empty — kept the previous voice.", "error");
      return;
    }
    if (value === saved) return;
    const result = await MS.savePatch({ voice: { voiceId: value } }, { message: "ElevenLabs voice saved" });
    if (!result?.ok) {
      input.value = settings().voice?.voiceId || saved;
      return;
    }
    input.value = value;
    const select = el("#elevenlabs-voice-select");
    if (select && select.options.length) {
      if (Array.from(select.options).some((option) => option.value === value)) select.value = value;
      else select.selectedIndex = -1;
    }
    setInline(msg, "ElevenLabs voice ID saved.", "success");
  }

  async function onEngineRadio(event) {
    const radio = event.target;
    const target = radio.value;
    const current = settings().voice?.engine || "kokoro";
    if (!radio.checked || target === current) return;
    const info = voiceState[target];
    if (!info?.ready) {
      showCallout(target, `${ENGINE_NAMES[target]} isn't ready`, info?.reason || `Finish setting up ${ENGINE_NAMES[target]} below first.`);
      for (const other of els("[data-engine-radio]")) other.checked = other.value === current;
      setVoiceStatus(`${ENGINE_NAMES[target]} can't be selected yet — ${info?.reason || "finish setup below first."}`, "error");
      return;
    }
    const result = await MS.savePatch({ voice: { engine: target } }, { message: `${ENGINE_NAMES[target]} selected` });
    if (!result?.ok) {
      for (const other of els("[data-engine-radio]")) other.checked = other.value === current;
      return;
    }
    clearCallout();
  }

  function syncVoiceControls() {
    const voice = settings().voice || {};
    const engine = voice.engine || "kokoro";
    for (const radio of els("[data-engine-radio]")) radio.checked = radio.value === engine;
    for (const panel of els("[data-engine-panel]")) panel.classList.toggle("is-current", panel.dataset.enginePanel === engine);
    const kokoro = el("#kokoro-voice");
    if (kokoro && typeof voice.voice === "string" && Array.from(kokoro.options).some((option) => option.value === voice.voice)) kokoro.value = voice.voice;
    const linnet = el("#linnet-voice");
    if (linnet && typeof voice.linnetVoice === "string") linnet.value = voice.linnetVoice;
    const voiceId = el("#elevenlabs-voice-id");
    if (voiceId && document.activeElement !== voiceId && typeof voice.voiceId === "string") voiceId.value = voice.voiceId;
    const es = el("#elevenlabs-voice-select");
    if (es && typeof voice.voiceId === "string" && Array.from(es.options).some((option) => option.value === voice.voiceId)) es.value = voice.voiceId;
    const speed = el("#voice-speed");
    if (speed && document.activeElement !== speed) speed.value = String(voice.speed ?? 0.95);
    const volume = el("#voice-volume");
    if (volume && document.activeElement !== volume) volume.value = String(voice.volume ?? 100);
    MS.updateOutputs();
  }
  function syncVoiceFromSettings() {
    if (!voiceReady) return;
    const engine = settings().voice?.engine || "kokoro";
    if (engine !== lastEngine) {
      lastEngine = engine;
      stopAudition({ silent: true, message: idleMessage(engine) });
    }
    syncVoiceControls();
    computeElevenLabs();
    computeCloudEngine("cartesia"); computeCloudEngine("speechify");
    updateEngineSelection();
  }

  /* ---------------- bindings ---------------- */
  function bindVoice() {
    const kokoroSelect = el("#kokoro-voice");
    if (kokoroSelect) kokoroSelect.replaceChildren(...KOKORO_VOICES.map(([id, label]) => new Option(label, id)));
    for (const radio of els("[data-engine-radio]")) radio.addEventListener("change", onEngineRadio);

    el("#kokoro-voice")?.addEventListener("change", async (event) => {
      const previous = settings().voice?.voice || "bm_george";
      const value = event.target.value;
      if (value === previous) return;
      const result = await MS.savePatch({ voice: { voice: value } }, { message: "Kokoro voice saved" });
      if (!result?.ok) { event.target.value = previous; return; }
      if (!currentAudio) setVoiceStatus(idleMessage(), "");
    });
    el("#linnet-voice")?.addEventListener("change", async (event) => {
      const previous = settings().voice?.linnetVoice || "linnet-en-m1";
      const value = event.target.value;
      if (value === previous) return;
      const result = await MS.savePatch({ voice: { linnetVoice: value } }, { message: "Linnet voice saved" });
      if (!result?.ok) { event.target.value = previous; return; }
      if (!currentAudio) setVoiceStatus(idleMessage(), "");
    });
    el("#elevenlabs-voice-id")?.addEventListener("change", saveElevenLabsVoiceId);
    for (const [provider, field] of [["cartesia", "cartesiaVoiceId"], ["speechify", "speechifyVoiceId"]]) {
      const input = el(`#${provider}-voice-id`);
      if (input) {
        input.value = settings().voice?.[field] || (provider === "cartesia" ? "f786b574-daa5-4673-aa0c-cbe3e8534c02" : "geffen_32");
        input.addEventListener("change", async () => { const value = input.value.trim(); if (value) await MS.savePatch({ voice: { [field]: value } }, { message: `${ENGINE_NAMES[provider]} voice saved` }); });
      }
    }
    el("#elevenlabs-voice-select")?.addEventListener("change", async (event) => {
      const value = event.target.value;
      if (!value) return;
      const input = el("#elevenlabs-voice-id");
      if (input) input.value = value;
      const result = await MS.savePatch({ voice: { voiceId: value } }, { message: "ElevenLabs voice saved" });
      if (result?.ok) setInline(el("#elevenlabs-message"), "ElevenLabs voice saved.", "success");
    });
    el("#elevenlabs-fetch-voices")?.addEventListener("click", fetchElevenLabsVoices);
    el('[data-test-provider="elevenlabs"]')?.addEventListener("click", testElevenLabs);

    const speed = el("#voice-speed");
    speed?.addEventListener("input", () => MS.updateOutputs());
    speed?.addEventListener("change", async (event) => {
      const fallback = settings().voice?.speed ?? 0.95;
      const parsed = Number(event.target.value);
      const value = Math.max(0.5, Math.min(1.5, Number.isFinite(parsed) ? parsed : fallback));
      const result = await MS.savePatch({ voice: { speed: value } }, { message: "Speaking speed saved" });
      if (!result?.ok) event.target.value = String(fallback);
      MS.updateOutputs();
    });
    const volume = el("#voice-volume");
    volume?.addEventListener("input", () => {
      MS.updateOutputs();
      if (currentAudio) currentAudio.volume = Math.max(0, Math.min(1, Number(volume.value) / 100));
    });
    volume?.addEventListener("change", async (event) => {
      const fallback = settings().voice?.volume ?? 100;
      const parsed = Math.round(Number(event.target.value));
      if (!Number.isFinite(parsed)) { event.target.value = String(fallback); return; }
      const value = Math.max(0, Math.min(100, parsed));
      const result = await MS.savePatch({ voice: { volume: value } }, { message: "Playback volume saved" });
      if (!result?.ok) event.target.value = String(fallback);
      MS.updateOutputs();
    });

    el("#voice-test")?.addEventListener("click", audition);
    el("#voice-test-stop")?.addEventListener("click", () => {
      try { Promise.resolve(marjin.voiceStop?.()).catch(() => {}); } catch { /* ignore */ }
      stopAudition({ message: "Playback stopped." });
    });
    el("#kokoro-install")?.addEventListener("click", installKokoro);
    el("#linnet-install")?.addEventListener("click", installLinnet);

    MS.on("provider-key-saved", (provider) => {
      if (provider === "cartesia" || provider === "speechify") { voiceState[provider].failed = false; computeCloudEngine(provider); return; }
      if (provider !== "elevenlabs") return;
      const info = voiceState.elevenlabs;
      info.verified = false; info.failed = false; info.error = "";
      computeElevenLabs();
    });
    MS.on("provider-key-removed", (provider) => {
      if (provider === "cartesia" || provider === "speechify") { voiceState[provider].failed = false; computeCloudEngine(provider); return; }
      if (provider !== "elevenlabs") return;
      const info = voiceState.elevenlabs;
      info.verified = false; info.failed = false; info.error = "";
      el("#elevenlabs-voice-select-wrap")?.classList.add("hidden");
      el("#elevenlabs-voice-select")?.replaceChildren();
      setInline(el("#elevenlabs-voices-message"), "");
      computeElevenLabs();
    });
  }

  /* ---------------- lifecycle ---------------- */
  async function initVoice() {
    if (voiceInitialized) return;
    voiceInitialized = true;
    voiceReady = true;
    syncVoiceFromSettings();
    setVoiceStatus(idleMessage(), "");
    await Promise.allSettled([refreshKokoro({ quiet: true }), refreshLinnet({ quiet: true })]);
    if (!currentAudio) setVoiceStatus(idleMessage(), "");
    updateEngineSelection();
  }

  bindVoice();
  MS.on("settings", syncVoiceFromSettings);
  MS.on("navigate", (section) => { if (section === "voice") initVoice(); });
  MS.on("ready", () => { if (state.section === "voice") initVoice(); });
})();
