(() => {
  "use strict";

  const MS = window.MarjinSettings;
  if (!MS) return;
  const { el, els, state } = MS;
  const marjin = window.marjin;
  const settings = () => state.settings || {};

  /* ---------------- General ---------------- */
  function bindGeneral() {
    el("#replay-onboarding")?.addEventListener("click", async () => {
      const button = el("#replay-onboarding");
      if (!button || button.disabled) return;
      const idle = button.textContent.trim();
      button.disabled = true;
      button.textContent = "Opening…";
      let result;
      try { result = await marjin.openOnboarding(); }
      catch (error) { result = { ok: false, error: error?.message || "Could not open the welcome tutorial." }; }
      button.disabled = false;
      button.textContent = idle;
      if (result && result.ok === false) MS.setSaveError(result.error || "Could not open the welcome tutorial");
      else MS.setSaved("Welcome tutorial opened");
    });
  }

  /* ---------------- Avatar media ---------------- */
  function bindAvatarMedia() {
    const button = el("#avatar-import");
    const label = el("#avatar-file-name");
    if (label && settings().customAvatarPath) label.textContent = "Custom avatar installed";
    button?.addEventListener("click", async () => {
      button.disabled = true;
      const idle = button.textContent;
      button.textContent = "Choosing…";
      try {
        const result = await marjin.importAvatar();
        if (result?.ok) {
          const saved = await MS.savePatch({ avatarStyle: "custom", customAvatarPath: result.path }, { message: "Custom avatar installed" });
          if (saved?.ok && label) label.textContent = result.name;
        } else if (result?.error) MS.setSaveError(result.error);
      } catch (error) { MS.setSaveError(error?.message || "Could not import avatar media."); }
      finally { button.disabled = false; button.textContent = idle; }
    });
  }

  /* ---------------- Computer Control ---------------- */
  function bindComputer() {
    for (const control of els("[data-computer-setting]")) {
      control.addEventListener("change", async () => {
        const key = control.dataset.computerSetting;
        const value = control.checked;
        const messages = {
          enabled: value ? "Computer Control enabled" : "Computer Control disabled",
          showConfirmations: value ? "Confirmation prompts on" : "Confirmation prompts off",
        };
        const result = await MS.savePatch({ computerControl: { [key]: value } }, { message: messages[key] || "Computer Control updated" });
        if (!result?.ok) control.checked = Boolean(settings().computerControl?.[key]);
      });
    }
  }

  /* ---------------- Live Mode ---------------- */
  function setCaptureStatus(text, kind = "") {
    const node = el("#capture-status");
    if (!node) return;
    node.classList.remove("error", "success", "working", "info");
    if (kind) node.classList.add(kind);
    node.textContent = text;
  }
  function renderLive(live) {
    const enabled = Boolean(live?.enabled);
    const active = Boolean(live?.active);
    const hours = Number(live?.retentionHours) || 6;
    const badge = el("#live-status");
    if (badge) {
      badge.textContent = active ? "Capturing" : enabled ? "On" : "Off";
      badge.className = `status-badge${active ? " accent" : enabled ? " connected" : ""}`;
      badge.title = enabled
        ? `Only authorized captures are permitted and they expire after ${hours} hours.`
        : "Every screenshot route is blocked while Live Mode is off.";
    }
    const dot = el("#nav-live-dot");
    if (dot) dot.className = `nav-dot${active ? " accent" : enabled ? " ok" : ""}`;
    const toggle = el('[data-setting="liveMode"]');
    if (toggle) toggle.checked = enabled;
  }
  async function loadLiveState() {
    let live;
    try { live = await marjin.getLiveModeState(); }
    catch { live = { enabled: Boolean(settings().liveMode), active: false, retentionHours: 6 }; }
    if (live && typeof live === "object") renderLive(live);
  }
  function bindLive() {
    marjin.onLiveModeState?.((live) => { if (live && typeof live === "object") renderLive(live); });
    const button = el("#capture-test");
    button?.addEventListener("click", async () => {
      if (button.disabled) return;
      const idle = button.textContent.trim();
      button.disabled = true;
      button.textContent = "Requesting capture…";
      setCaptureStatus("Requesting an authorized test screenshot…", "working");
      let result;
      try { result = await marjin.captureScreenshot("user_requested"); }
      catch (error) { result = { ok: false, error: error?.message || "Screenshot capture failed." }; }
      button.disabled = false;
      button.textContent = idle;
      if (result?.ok) {
        const expires = result.expiresAt ? new Date(result.expiresAt) : null;
        const when = expires && !Number.isNaN(expires.getTime())
          ? expires.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
          : "";
        setCaptureStatus(
          when ? `Authorized screenshot captured · expires around ${when} (kept up to six hours).` : "Authorized screenshot captured · kept for up to six hours.",
          "success"
        );
      } else {
        setCaptureStatus(result?.error || "The capture request was blocked.", "error");
      }
      loadLiveState();
    });
  }

  /* ---------------- Google account & sync ---------------- */
  let googleBusy = false;
  let googleAccount = null;

  function restoreGoogleButtons() {
    const sidebar = el("#google-login");
    const secondary = el("#google-login-secondary");
    const signOut = el("#google-sign-out");
    if (googleAccount) { updateGoogleAccount(googleAccount); return; }
    if (sidebar) { sidebar.textContent = "Sign in"; sidebar.disabled = false; sidebar.title = "Connect a Google account"; sidebar.setAttribute("aria-label", "Sign in with Google"); }
    if (secondary) { secondary.textContent = "Sign in with Google"; secondary.disabled = false; }
    if (signOut) signOut.disabled = true;
  }
  function updateGoogleAccount(account) {
    const valid = account && typeof account === "object" && (account.email || account.name);
    googleAccount = valid ? account : null;
    const nameNode = el("#account-name");
    const emailNode = el("#account-email");
    const avatar = el("#avatar");
    const sidebar = el("#google-login");
    const secondary = el("#google-login-secondary");
    const signOut = el("#google-sign-out");
    const heading = el("#google-account-heading");
    const detail = el("#google-account-detail");
    const navBadge = el("#google-nav-status");
    const navDot = el("#nav-google-dot");
    if (!googleAccount) {
      if (nameNode) nameNode.textContent = "Not signed in";
      if (emailNode) emailNode.textContent = "Connect Google";
      if (avatar) { avatar.textContent = "G"; avatar.style.backgroundImage = ""; }
      if (sidebar) { sidebar.textContent = "Sign in"; sidebar.disabled = false; sidebar.title = "Connect a Google account"; sidebar.setAttribute("aria-label", "Sign in with Google"); }
      if (secondary) { secondary.textContent = "Sign in with Google"; secondary.disabled = false; }
      if (signOut) signOut.disabled = true;
      if (heading) heading.textContent = "Not connected";
      if (detail) detail.textContent = "Settings sync is off until you connect Google.";
      if (navBadge) { navBadge.textContent = "Not connected"; navBadge.className = "status-badge"; }
      if (navDot) navDot.className = "nav-dot";
      return;
    }
    const name = String(googleAccount.name || "Google account");
    const email = String(googleAccount.email || "Connected");
    if (nameNode) nameNode.textContent = name;
    if (emailNode) emailNode.textContent = email;
    if (avatar) {
      const picture = typeof googleAccount.picture === "string" && /^data:image\//i.test(googleAccount.picture)
        ? googleAccount.picture.replace(/["\\\r\n]/g, "")
        : "";
      avatar.textContent = picture ? "" : name.slice(0, 1).toUpperCase();
      avatar.style.backgroundImage = picture ? `url("${picture}")` : "";
    }
    if (sidebar) { sidebar.textContent = "✓"; sidebar.disabled = true; sidebar.title = `Connected · ${email}`; sidebar.setAttribute("aria-label", `Google account connected: ${email}`); }
    if (secondary) { secondary.textContent = "Connected"; secondary.disabled = true; }
    if (signOut) signOut.disabled = false;
    if (heading) heading.textContent = name;
    if (detail) detail.textContent = `Signed in as ${email}. Supported preferences sync through your private Drive app data folder.`;
    if (navBadge) { navBadge.textContent = "Connected"; navBadge.className = "status-badge connected"; }
    if (navDot) navDot.className = "nav-dot ok";
  }
  function updateGoogleSyncState(next = {}) {
    const value = next && typeof next === "object" ? next : {};
    const status = value.status || "disconnected";
    const node = el("#google-sync-status");
    const navBadge = el("#google-nav-status");
    const navDot = el("#nav-google-dot");
    let label = "Not connected";
    let kind = "";
    if (status === "pending") { label = "Settings changed · waiting to sync…"; kind = "working"; }
    else if (status === "syncing") { label = "Synchronizing settings…"; kind = "working"; }
    else if (status === "synced") {
      const when = value.lastSyncedAt ? new Date(value.lastSyncedAt) : null;
      const time = when && !Number.isNaN(when.getTime()) ? when.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
      label = time ? `Synced · ${time}` : "Settings synchronized";
      kind = "success";
    } else if (status === "error") {
      label = value.error || "Settings sync failed";
      kind = "error";
    }
    if (node) {
      node.classList.remove("error", "success", "working", "info");
      if (kind) node.classList.add(kind);
      node.textContent = label;
    }
    if (navDot && googleAccount) {
      navDot.className = `nav-dot${status === "error" ? " error" : status === "syncing" || status === "pending" ? " warn" : " ok"}`;
    }
    if (navBadge) {
      if (status === "error") { navBadge.textContent = "Sync error"; navBadge.className = "status-badge error"; }
      else if (status === "synced") { navBadge.textContent = "Synced"; navBadge.className = "status-badge connected"; }
      else if (status === "syncing" || status === "pending") { navBadge.textContent = "Syncing…"; navBadge.className = "status-badge warn"; }
      else if (googleAccount) { navBadge.textContent = "Connected"; navBadge.className = "status-badge connected"; }
      else { navBadge.textContent = "Not connected"; navBadge.className = "status-badge"; }
    }
  }
  function setSyncError(text) {
    const node = el("#google-sync-status");
    if (node) {
      node.classList.remove("success", "working", "info");
      node.classList.add("error");
      node.textContent = text;
    }
    const navBadge = el("#google-nav-status");
    if (navBadge) {
      navBadge.textContent = googleAccount ? "Sync error" : "Not connected";
      navBadge.className = `status-badge${googleAccount ? " error" : ""}`;
    }
    const dot = el("#nav-google-dot");
    if (dot) dot.className = `nav-dot${googleAccount ? " error" : ""}`;
  }
  async function startGoogleSignIn() {
    if (googleBusy || googleAccount) return;
    googleBusy = true;
    const sidebar = el("#google-login");
    const secondary = el("#google-login-secondary");
    const signOut = el("#google-sign-out");
    if (sidebar) { sidebar.disabled = true; sidebar.textContent = "Opening…"; }
    if (secondary) { secondary.disabled = true; secondary.textContent = "Opening Google…"; }
    if (signOut) signOut.disabled = true;
    updateGoogleSyncState({ status: "pending" });
    const node = el("#google-sync-status");
    if (node) node.textContent = "Opening Google sign-in in your browser…";
    let result;
    try { result = await marjin.googleSignIn(); }
    catch (error) { result = { ok: false, error: error?.message || "Could not start Google sign-in." }; }
    googleBusy = false;
    if (result?.ok) {
      if (!googleAccount) {
        if (sidebar) { sidebar.textContent = "Waiting…"; sidebar.disabled = true; }
        if (secondary) { secondary.textContent = "Waiting for Google…"; secondary.disabled = true; }
        const waiting = el("#google-sync-status");
        if (waiting) waiting.textContent = "Complete sign-in in your browser. Marjin is waiting for Google…";
      }
      return result;
    }
    if (googleAccount) { updateGoogleAccount(googleAccount); return result; }
    restoreGoogleButtons();
    const reason = result?.reason === "missing_google_oauth_config"
      ? "Google sign-in isn't configured yet. Add GOOGLE_CLIENT_ID to Marjin's local .env file, then try again."
      : (result?.error || "Could not start Google sign-in.");
    setSyncError(reason);
    return result;
  }
  async function signOutGoogle() {
    const button = el("#google-sign-out");
    if (!button || button.disabled) return;
    const idle = button.textContent.trim();
    button.disabled = true;
    button.textContent = "Signing out…";
    let result;
    try { result = await marjin.googleSignOut(); }
    catch (error) { result = { ok: false, error: error?.message || "Could not sign out of Google." }; }
    button.textContent = idle;
    if (result?.ok) {
      googleAccount = null;
      updateGoogleAccount(null);
      updateGoogleSyncState({ status: "disconnected", lastSyncedAt: null, error: "" });
      MS.setSaved("Signed out of Google");
    } else {
      button.disabled = false;
      setSyncError(result?.error || "Could not sign out. Try again.");
    }
  }
  function bindGoogle() {
    el("#google-login")?.addEventListener("click", startGoogleSignIn);
    el("#google-login-secondary")?.addEventListener("click", startGoogleSignIn);
    el("#google-sign-out")?.addEventListener("click", signOutGoogle);
    marjin.onGoogleAccount?.((account) => {
      googleBusy = false;
      updateGoogleAccount(account);
      if (!googleAccount) updateGoogleSyncState({ status: "disconnected", lastSyncedAt: null, error: "" });
    });
    marjin.onGoogleSyncState?.((next) => updateGoogleSyncState(next));
    marjin.onGoogleError?.((error) => {
      googleBusy = false;
      if (googleAccount) updateGoogleAccount(googleAccount);
      else restoreGoogleButtons();
      setSyncError(String(error || "Google sign-in failed."));
    });
  }
  async function initGoogle() {
    const current = settings();
    googleAccount = null;
    updateGoogleAccount(current.googleAccount || null);
    updateGoogleSyncState(current.googleSyncState || { status: current.googleAccount ? "syncing" : "disconnected" });
    try {
      const synced = await marjin.getGoogleSyncState();
      if (synced && typeof synced === "object") updateGoogleSyncState(synced);
    } catch { /* state events will keep this current */ }
  }

  bindGeneral();
  bindAvatarMedia();
  bindComputer();
  bindLive();
  bindGoogle();
  MS.on("ready", () => {
    loadLiveState();
    initGoogle();
  });
  MS.start().catch((error) => console.error("Marjin settings failed to start:", error));
})();
