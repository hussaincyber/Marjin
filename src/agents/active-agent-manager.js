const crypto = require("node:crypto");

class ActiveAgentManager {
  constructor({ providerDefinitions, getSecret, getSettings, saveSettings, onCancel } = {}) {
    this.providerDefinitions = providerDefinitions || {};
    this.getSecret = getSecret || (() => "");
    this.getSettings = getSettings || (() => ({}));
    this.saveSettings = saveSettings || (() => {});
    this.onCancel = onCancel || (() => {});
    this.active = { provider: "", model: "" };
    this.currentTask = null;
  }

  initialize() {
    const settings = this.getSettings();
    const provider = this.providerDefinitions[settings.provider] ? settings.provider : "gemini";
    const model = settings.providers?.[provider]?.model || "";
    this.active = { provider, model };
    return this.snapshot();
  }

  snapshot() {
    return {
      provider: this.active.provider,
      model: this.active.model,
      busy: Boolean(this.currentTask),
      sessionId: this.currentTask?.id || null,
    };
  }

  isActive(provider) {
    return this.active.provider === provider;
  }

  switch(provider, model = "") {
    if (!this.providerDefinitions[provider] || this.providerDefinitions[provider].voiceOnly) {
      throw new Error("That provider cannot be an active AI brain");
    }
    if (this.currentTask) this.cancel("active_agent_switched");
    const settings = this.getSettings();
    this.active = {
      provider,
      model: model || settings.providers?.[provider]?.model || "",
    };
    settings.provider = provider;
    if (settings.providers?.[provider] && this.active.model) settings.providers[provider].model = this.active.model;
    this.saveSettings(settings);
    return this.snapshot();
  }

  beginTask(provider) {
    if (!this.isActive(provider)) throw new Error("The requested provider is not Marjin's active AI brain");
    if (this.currentTask) throw new Error("Marjin is already running one AI task");
    const controller = new AbortController();
    const task = { id: crypto.randomUUID(), provider, controller };
    this.currentTask = task;
    return { id: task.id, signal: controller.signal };
  }

  assertSession(sessionId) {
    if (!this.currentTask || this.currentTask.id !== sessionId) {
      throw new Error("This computer action is no longer authorized for the active AI session");
    }
    return this.currentTask;
  }

  finish(sessionId) {
    if (this.currentTask?.id === sessionId) this.currentTask = null;
  }

  cancel(reason = "cancelled") {
    const task = this.currentTask;
    if (!task) return false;
    task.controller.abort(reason);
    this.currentTask = null;
    this.onCancel({ ...task, reason });
    return true;
  }
}

module.exports = { ActiveAgentManager };
