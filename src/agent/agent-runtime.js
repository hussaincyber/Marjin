const crypto = require("node:crypto");
const { requiresConfirmation } = require("../control/action-policy");
const { classifyPrompt } = require("../control/confirmation-policy");
const { ProviderToolAdapter, isLegacyActionText } = require("../providers/provider-tool-adapter");

const MAX_STEPS = 30;

function normalizeComputerAction(value, provider = "gemini") {
  const adapter = new ProviderToolAdapter(provider);
  if (value && typeof value === "object" && Array.isArray(value.toolCalls)) {
    const call = value.toolCalls.find((item) => item.name === "computer_action" || item.name === "computer");
    if (!call) return null;
    try { return adapter.validateCall(call).arguments; } catch { return null; }
  }
  return null;
}

// Kept as a diagnostic-only helper. Legacy text is never executed.
function extractAction(value, provider = "gemini") {
  if (typeof value === "string" && isLegacyActionText(value)) return null;
  return normalizeComputerAction(value, provider);
}

function createAgentPrompt(message) {
  return String(message || "").trim();
}

function abortError(signal) {
  if (!signal?.aborted) return null;
  const error = new Error("The task was cancelled");
  error.name = "AbortError";
  return error;
}

function safeFinalText(value, onDiagnostic) {
  const text = typeof value === "object" ? String(value?.text || "") : String(value || "");
  if (isLegacyActionText(text)) {
    onDiagnostic?.("Provider returned a legacy MARJIN_ACTION text payload; it was not executed or displayed.");
    return "I couldn't execute that request because the provider returned an unsupported legacy action format.";
  }
  return text.trim();
}

async function runAgentTask({
  message,
  provider,
  complete,
  executeAction,
  confirmAction,
  computerUse = false,
  signal,
  assertSession,
  onActivity,
  onDiagnostic,
  initialHistory = [],
}) {
  if (!String(message || "").trim()) throw new Error("Enter a message before submitting it");
  const adapter = new ProviderToolAdapter(provider);
  const history = Array.isArray(initialHistory)
    ? initialHistory.slice(-6).filter((entry) => entry && ["user", "assistant"].includes(entry.role) && typeof entry.content === "string")
    : [];
  const actions = [];
  const results = [];
  const seenCalls = new Set();
  let seeded = false;
  let response = await complete(createAgentPrompt(message), { history, tools: computerUse ? adapter.apiTools() : [] });

  for (let step = 0; step < MAX_STEPS; step += 1) {
    const cancelled = abortError(signal);
    if (cancelled) throw cancelled;
    assertSession?.();
    const normalized = adapter.normalizeResponse(response);
    if (!normalized.toolCalls.length) {
      return {
        text: safeFinalText(normalized.text || response, onDiagnostic) || "Marjin completed the request.",
        action: actions[0] || null,
        actions,
        results,
        risk: classifyPrompt(message),
      };
    }
    if (!computerUse) {
      onDiagnostic?.("Provider returned a computer tool call while computer control is disabled.");
      return { text: "Computer control is off, so I did not run the requested action.", actions, results, risk: classifyPrompt(message) };
    }

    if (!seeded) {
      seeded = true;
      history.push({ role: "user", content: String(message) });
    }
    let imageForNextResponse;
    for (const rawCall of normalized.toolCalls) {
      let call;
      try {
        call = adapter.validateCall(rawCall);
      } catch (error) {
        const rejectedCall = adapter.normalizeCall(rawCall) || { id: "", name: "" };
        const rejected = { ok: false, error: `Tool call rejected by Marjin validation: ${error.message}` };
        results.push({ action: rejectedCall.arguments || {}, result: rejected });
        history.push({ role: "assistant", toolCall: rejectedCall });
        history.push({ role: "tool", toolCallId: rejectedCall.id, name: rejectedCall.name || "computer_action", result: rejected });
        onDiagnostic?.(rejected.error);
        onActivity?.({ type: "tool", state: "blocked", message: "Invalid computer action blocked" });
        continue;
      }
      const callKey = call.id || crypto.createHash("sha256").update(JSON.stringify(call.arguments)).digest("hex");
      history.push({ role: "assistant", toolCall: call });
      if (seenCalls.has(callKey)) {
        const duplicate = { ok: false, error: "Duplicate tool call was blocked; do not repeat the same action." };
        results.push({ action: call.arguments, result: duplicate });
        history.push({ role: "tool", toolCallId: call.id, name: call.name, result: duplicate });
        onActivity?.({ type: "tool", state: "blocked", action: call.arguments, message: duplicate.error });
        continue;
      }
      seenCalls.add(callKey);
      const action = call.arguments;
      actions.push(action);
      onActivity?.({ type: "tool", state: "requested", action, message: `Requested ${action.type.replaceAll("_", " ")}` });
      if (requiresConfirmation(action)) {
        const approved = await confirmAction(action);
        if (!approved) {
          const declined = { ok: false, error: "The user declined this action.", declined: true };
          results.push({ action, result: declined });
          history.push({ role: "tool", toolCallId: call.id, name: call.name, result: declined });
          onActivity?.({ type: "tool", state: "declined", action, message: "Action declined" });
          continue;
        }
      }
      const beforeActionCancel = abortError(signal);
      if (beforeActionCancel) throw beforeActionCancel;
      assertSession?.();
      let result;
      try {
        onActivity?.({ type: "tool", state: "running", action, message: `Running ${action.type.replaceAll("_", " ")}` });
        result = await executeAction(action);
      } catch (error) {
        if (error.name === "AbortError") throw error;
        result = { ok: false, error: error.message };
      }
      if (result?.image) imageForNextResponse = result.image;
      const publicResult = {
        ok: Boolean(result?.ok),
        ...(result?.error ? { error: String(result.error) } : {}),
        ...(result?.summary ? { summary: String(result.summary) } : {}),
        ...(result?.data !== undefined ? { data: result.data } : {}),
      };
      results.push({ action, result: publicResult });
      history.push({ role: "tool", toolCallId: call.id, name: call.name, result: publicResult });
      onActivity?.({
        type: "tool",
        state: publicResult.ok ? "completed" : "failed",
        action,
        message: publicResult.ok ? (publicResult.summary || "Action completed") : (publicResult.error || "Action failed"),
      });
    }
    response = await complete(
      "Use the actual tool results above to continue the user's request. Do not repeat completed actions. Return a concise final answer when finished.",
      { history, tools: adapter.apiTools(), image: imageForNextResponse },
    );
  }
  return {
    text: "I stopped after the maximum number of computer actions.",
    action: actions[0] || null,
    actions,
    results,
    bounded: true,
    risk: classifyPrompt(message),
  };
}

module.exports = { runAgentTask, extractAction, createAgentPrompt, normalizeComputerAction, MAX_STEPS };
