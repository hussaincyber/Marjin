const shell = document.querySelector("#pill-shell");
const form = document.querySelector("#task-form");
const input = document.querySelector("#task-input");
const sendBtn = document.querySelector("#send-btn");
const stopBtn = document.querySelector("#stop-btn");
const status = document.querySelector("#status");
const compactStatus = document.querySelector("#compact-status");
const assistantOutput = document.querySelector("#assistant-output");
const liveNotch = document.querySelector("#live-notch");
const closeBtn = document.querySelector("#close-pill");
let currentAudio = null;
let currentAudioUrl = "";
let playbackVolume = 0.85;
let isExpanded = false;
let isBusy = false;
let lastInteractive = false;
let loadedCustomAvatarPath = "";
const uiSoundCache = new Map();
function playUiSound(name) {
  try {
    let audio = uiSoundCache.get(name);
    if (!audio) {
      audio = new Audio(`assets/${name === "error" ? "ui-error" : "ui-open"}.mp3`);
      audio.preload = "auto";
      uiSoundCache.set(name, audio);
    }
    audio.pause();
    audio.currentTime = 0;
    audio.volume = 0.42;
    const playback = audio.play();
    playback?.catch(() => {});
  } catch { /* UI sounds must never interrupt assistant actions. */ }
}


// Click-through handling: only interactive zones capture mouse events; empty canvas passes clicks to the desktop.
function setInteractive(interactive) {
  const next = Boolean(interactive);
  if (next === lastInteractive) return;
  lastInteractive = next;
  window.marjin.setOverlayInteractive?.(next);
}

document.addEventListener("mousemove", (event) => {
  const overInteractive = Boolean(event.target?.closest?.(".interactive-zone"));
  setInteractive(overInteractive);
});
document.addEventListener("mouseleave", () => setInteractive(false));

document.querySelector("#settings").addEventListener("click", () => window.marjin.openSettings());
closeBtn.addEventListener("click", () => {
  setInteractive(false);
  window.marjin.closeOverlay();
});
stopBtn.addEventListener("click", () => {
  window.marjin.cancelTask().catch(() => {});
});

function setStatus(text) {
  const value = String(text || "Ready");
  status.textContent = value;
  compactStatus.textContent = value === "Ready" ? "" : value;
}

function setBusy(busy) {
  isBusy = Boolean(busy);
  sendBtn.hidden = isBusy;
  sendBtn.disabled = isBusy;
  stopBtn.hidden = !isBusy;
}

function setExpanded(expanded) {
  isExpanded = Boolean(expanded);
  shell.classList.toggle("expanded", isExpanded);
}

function applySettings(settings) {
  const root = document.documentElement;
  document.body.dataset.theme = settings.theme || "dark";
  document.body.dataset.material = settings.material === "glass" ? "glass" : "solid";
  root.style.setProperty("--accent", settings.accent || "#ff8510");
  root.style.setProperty("--primary", settings.primaryColor || "#0f1219");
  root.style.setProperty("--secondary", settings.secondaryColor || "#171b25");
  root.style.setProperty("--font-scale", Number(settings.fontSize || 100) / 100);
  root.style.setProperty("--pill-scale", Number(settings.pillScale || 100) / 100);
  root.style.setProperty("--mascot-scale", Number(settings.mascotScale || 100) / 100);
  document.body.classList.toggle("reduced-motion", Boolean(settings.reducedMotion));
  document.body.classList.toggle("mascot-static", settings.mascotAnimation === false);
  playbackVolume = Math.max(0, Math.min(1, Number(settings.voice?.volume ?? 85) / 100));
  document.body.dataset.avatar = ["fire", "orb", "gemini", "custom"].includes(settings.avatarStyle) ? settings.avatarStyle : "fire";
  const avatarImage = document.querySelector("#avatar-custom-image");
  const avatarVideo = document.querySelector("#avatar-custom-video");
  const mascotImage = document.querySelector("#mascot-custom-image");
  const mascotVideo = document.querySelector("#mascot-custom-video");
  if (settings.avatarStyle === "custom" && settings.customAvatarPath) {
    if (loadedCustomAvatarPath !== settings.customAvatarPath) window.marjin.loadAvatar?.().then((result) => {
      if (!result?.ok) return;
      loadedCustomAvatarPath = settings.customAvatarPath;
      const url = `data:${result.mime};base64,${result.media}`;
      if (result.mediaType === "video") {
        const animate = settings.mascotAnimation !== false && !settings.reducedMotion;
        for (const video of [avatarVideo, mascotVideo]) {
          if (!video) continue;
          video.src = url; video.classList.add("active");
          if (animate) video.play().catch(() => {}); else video.pause();
        }
        avatarImage?.classList.remove("active"); mascotImage?.classList.remove("active");
      } else {
        for (const image of [avatarImage, mascotImage]) { if (image) { image.src = url; image.classList.add("active"); } }
        for (const video of [avatarVideo, mascotVideo]) { if (video) { video.classList.remove("active"); video.pause(); video.removeAttribute("src"); } }
      }
    }).catch(() => {});
  } else {
    for (const image of [avatarImage, mascotImage]) image?.classList.remove("active");
    for (const video of [avatarVideo, mascotVideo]) { if (video) { video.classList.remove("active"); video.pause(); video.removeAttribute("src"); } }
    if (settings.avatarStyle !== "custom") loadedCustomAvatarPath = "";
  }
  const shouldAnimateVideo = settings.mascotAnimation !== false && !settings.reducedMotion;
  for (const video of [avatarVideo, mascotVideo]) {
    if (!video?.src) continue;
    if (shouldAnimateVideo) video.play().catch(() => {}); else video.pause();
  }
  const notchLabel = document.querySelector("#live-notch-label");
  if (notchLabel) notchLabel.textContent = `Live mode on · Press ${String(settings.stopShortcut || "Shift+Escape").replace("Shift+Escape", "Shift+Esc")} to stop`;
}

function applyLiveMode(state) {
  const enabled = Boolean(state?.enabled);
  const active = Boolean(state?.active);
  liveNotch.classList.toggle("enabled", enabled);
  liveNotch.classList.toggle("active", active);
  liveNotch.title = active
    ? "Live Mode is capturing an authorized screenshot"
    : enabled
      ? "Live Mode is on (task screenshots authorized)"
      : "Live Mode is off (screenshots blocked)";
  liveNotch.setAttribute("aria-label", liveNotch.title);
}

window.marjin.getSettings().then(applySettings).catch(() => {});
window.marjin.onSettingsUpdated(applySettings);
window.marjin.onLiveModeState(applyLiveMode);
window.marjin.getLiveModeState().then(applyLiveMode).catch(() => {});

window.marjin.onAgentActivity((activity) => {
  if (!activity?.message) return;
  setStatus(activity.message);
  const toolRunning = activity.type === "tool" && ["requested", "running"].includes(activity.state);
  shell.classList.toggle("live-tool-active", toolRunning);
  shell.classList.toggle("thinking", activity.type === "task" && activity.state === "started");
  liveNotch.classList.toggle("working", toolRunning);
  if (activity.state === "completed" || activity.state === "cancelled" || activity.state === "failed") {
    shell.classList.remove("live-tool-active", "thinking");
    liveNotch.classList.remove("working");
    setBusy(false);
    window.setTimeout(() => {
      if (status.textContent === activity.message) setStatus("Ready");
    }, 1800);
  }
});

function finalText(value) {
  const text = String(value || "").trim();
  return /MARJIN_ACTION\s*:/i.test(text)
    ? "I couldn't display that response because it used an unsupported legacy action format."
    : text;
}

let lastFailed = "";
const retry = Object.assign(document.createElement("button"), { type: "button", textContent: "Try again", hidden: true });
assistantOutput.after(retry);
retry.addEventListener("click", () => { if (isBusy) return; input.value = lastFailed; form.requestSubmit(); });
window.marjin.onPillReset(() => {
  if (isBusy) return;
  playUiSound("open");
  stopAudio();
  shell.classList.remove("speaking", "thinking", "live-tool-active");
  assistantOutput.textContent = "";
  assistantOutput.classList.remove("is-error");
  input.value = "";
  retry.hidden = true;
  setExpanded(false);
  setStatus("Ready");
  input.focus();
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (isBusy) return;
  const message = input.value.trim();
  if (!message) return;
  setBusy(true);
  retry.hidden = true;
  setStatus("Thinking…");
  assistantOutput.classList.remove("is-error");
  assistantOutput.textContent = "Thinking…";
  setExpanded(true);
  try {
    const result = await window.marjin.submitTask(message);
    if (result.ok) {
      assistantOutput.textContent = finalText(result.text) || "Done.";
      setStatus("Ready");
      input.value = "";
    } else {
      playUiSound("error");
      assistantOutput.classList.add("is-error");
      assistantOutput.textContent = result.error || "Task failed.";
      lastFailed = message;
      retry.hidden = false;
      setStatus("Error");
    }
    if (result.voiceError) assistantOutput.textContent += `\n\nVoice failed: ${result.voiceError}`;
    assistantOutput.scrollTop = 0;
    if (result.ok && result.speech) playAudio(result.speech, result.mime);
  } catch (error) {
    playUiSound("error");
    assistantOutput.classList.add("is-error");
    assistantOutput.textContent = error.message || "Task failed.";
    lastFailed = message;
    retry.hidden = false;
    setStatus("Error");
  } finally {
    setBusy(false);
  }
});

function stopAudio() {
  if (currentAudio) {
    try { currentAudio.pause(); } catch {}
    currentAudio.removeAttribute("src");
    try { currentAudio.load(); } catch {}
    currentAudio = null;
  }
  if (currentAudioUrl) {
    URL.revokeObjectURL(currentAudioUrl);
    currentAudioUrl = "";
  }
}

function playAudio(base64, mime = "audio/mpeg") {
  if (!base64) return;
  stopAudio();
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    // Blob URLs are governed by the page CSP media-src; data: URLs were blocked there.
    const url = URL.createObjectURL(new Blob([bytes], { type: mime || "audio/mpeg" }));
    currentAudioUrl = url;
    const audio = new Audio(url);
    audio.volume = playbackVolume;
    currentAudio = audio;
    shell.classList.add("speaking");
    const release = () => {
      shell.classList.remove("speaking");
      URL.revokeObjectURL(url);
      if (currentAudioUrl === url) currentAudioUrl = "";
      if (currentAudio === audio) currentAudio = null;
    };
    audio.addEventListener("ended", release, { once: true });
    audio.addEventListener("error", () => {
      release();
      const mediaError = audio.error;
      setStatus(`Voice playback failed${mediaError?.code ? ` (media error ${mediaError.code})` : ""}`);
      window.setTimeout(() => { if (status.textContent.startsWith("Voice playback failed")) setStatus("Ready"); }, 3500);
    }, { once: true });
    audio.play().catch((error) => {
      release();
      if (error?.name === "AbortError") return;
      const mediaError = audio.error;
      setStatus(`Voice playback failed${mediaError?.code ? ` (media error ${mediaError.code})` : ""}`);
      window.setTimeout(() => { if (status.textContent.startsWith("Voice playback failed")) setStatus("Ready"); }, 3500);
    });
  } catch (error) {
    stopAudio();
    setStatus("Voice playback failed");
  }
}

window.marjin.onFocusInput?.(() => { input.focus(); input.select(); });
document.addEventListener("keydown", (event) => {
  const target = event.target;
  const typing = target && (target.matches?.("input, textarea, select") || target.isContentEditable);
  if (event.key === "/" && !event.ctrlKey && !event.altKey && !event.metaKey && !typing) {
    event.preventDefault();
    input.focus();
    return;
  }
  if (event.key === "Escape" && event.shiftKey) {
    event.preventDefault();
    window.marjin.cancelTask().catch(() => {});
    return;
  }
  if (event.key === "Escape") {
    stopAudio();
    if (isExpanded) {
      setExpanded(false);
    } else {
      setInteractive(false);
      window.marjin.closeOverlay();
    }
  }
});
