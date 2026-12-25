const { validateAction } = require("../control/action-policy");

const TOOL_NAME = "computer_action";
const ACTION_TYPES = Object.freeze([
  "launch_application",
  "open_url",
  "focus_window",
  "get_active_window",
  "list_windows",
  "mouse_move",
  "mouse_click",
  "mouse_double_click",
  "mouse_scroll",
  "keyboard_press",
  "keyboard_type",
  "take_screenshot",
]);

const ACTION_PROPERTIES = Object.freeze({
  type: { type: "string", enum: ACTION_TYPES },
  application: { type: "string" },
  url: { type: "string" },
  title: { type: "string" },
  x: { type: "number" },
  y: { type: "number" },
  button: { type: "string", enum: ["left", "right", "middle"] },
  clicks: { type: "number" },
  delta: { type: "number" },
  key: { type: "string" },
  text: { type: "string" },
  reason: { type: "string" },
});

class ProviderToolAdapter {
  constructor(provider) {
    this.provider = provider;
  }

  definition() {
    if (this.provider === "anthropic") {
      return {
        name: TOOL_NAME,
        description: "Request one validated Marjin computer action. Marjin performs it locally and returns the actual result.",
        input_schema: { type: "object", properties: ACTION_PROPERTIES, required: ["type"], additionalProperties: false },
      };
    }
    return {
      type: "function",
      name: TOOL_NAME,
      description: "Request one validated Marjin computer action. Marjin performs it locally and returns the actual result.",
      parameters: { type: "object", properties: ACTION_PROPERTIES, required: ["type"], additionalProperties: false },
    };
  }

  tools() {
    return [this.definition()];
  }

  apiTools() {
    if (["openai", "openrouter", "deepseek", "ollama"].includes(this.provider)) {
      const definition = this.definition();
      return [{
        type: "function",
        function: {
          name: definition.name,
          description: definition.description,
          parameters: definition.parameters,
        },
      }];
    }
    return this.tools();
  }

  normalizeCall(call) {
    if (!call) return null;
    let args = call.arguments ?? call.input ?? call.function?.arguments ?? {};
    if (typeof args === "string") {
      try { args = JSON.parse(args); } catch { args = {}; }
    }
    return {
      id: String(call.id || call.call_id || call.tool_use_id || call.function?.id || ""),
      name: String(call.name || call.function?.name || ""),
      arguments: args && typeof args === "object" ? args : {},
    };
  }

  normalizeResponse(response, raw = response) {
    const calls = Array.isArray(response?.toolCalls)
      ? response.toolCalls.map((call) => this.normalizeCall(call)).filter(Boolean)
      : [];
    return {
      text: typeof response?.text === "string" ? response.text : "",
      toolCalls: calls,
      raw,
    };
  }

  validateCall(call) {
    const normalized = this.normalizeCall(call);
    if (!normalized || normalized.name !== TOOL_NAME) throw new Error("Provider returned an unsupported computer tool");
    return { ...normalized, arguments: validateAction(normalized.arguments) };
  }

  result(call, result) {
    const payload = {
      ok: Boolean(result?.ok),
      ...(result?.error ? { error: String(result.error) } : {}),
      ...(result?.data !== undefined ? { data: result.data } : {}),
      ...(result?.summary ? { summary: String(result.summary) } : {}),
    };
    return {
      type: "tool_result",
      callId: call.id,
      name: TOOL_NAME,
      result: payload,
    };
  }
}

function isLegacyActionText(value) {
  return typeof value === "string" && /MARJIN_ACTION\s*:/i.test(value);
}

module.exports = {
  ACTION_TYPES,
  TOOL_NAME,
  ProviderToolAdapter,
  isLegacyActionText,
};
