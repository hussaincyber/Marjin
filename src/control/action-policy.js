const RISK_LEVELS = Object.freeze({
  none: 0,
  confirm: 1,
  sensitive: 2,
});

const ACTION_DEFINITIONS = Object.freeze({
  mouse_move: { risk: "none", fields: ["x", "y"] },
  mouse_click: { risk: "none", fields: ["button", "clicks", "x", "y"] },
  mouse_double_click: { risk: "none", fields: ["x", "y"] },
  mouse_scroll: { risk: "none", fields: ["delta"] },
  keyboard_type: { risk: "sensitive", fields: ["text"] },
  keyboard_press: { risk: "sensitive", fields: ["key"] },
  focus_window: { risk: "none", fields: ["title"] },
  get_active_window: { risk: "none", fields: [] },
  list_windows: { risk: "none", fields: [] },
  launch_application: { risk: "confirm", fields: ["application"] },
  open_url: { risk: "confirm", fields: ["url"] },
  // LiveModeService is the permission boundary; keeping this non-confirming avoids
  // a dialog for every frame while Live Mode remains enabled.
  take_screenshot: { risk: "none", fields: ["reason"] },
});

const APPLICATIONS = Object.freeze({
  notepad: { executable: "notepad.exe", label: "Notepad" },
  calculator: { executable: "calc.exe", label: "Calculator" },
  paint: { executable: "mspaint.exe", label: "Paint" },
  explorer: { executable: "explorer.exe", label: "File Explorer" },
  browser: { executable: "msedge.exe", label: "Microsoft Edge" },
});

const ALLOWED_KEYS = new Set([
  "ENTER", "ESC", "TAB", "BACKSPACE", "DELETE", "SPACE",
  "UP", "DOWN", "LEFT", "RIGHT", "HOME", "END", "PAGEUP", "PAGEDOWN",
  "CTRL", "ALT", "SHIFT", "WIN", "F1", "F2", "F3", "F4", "F5", "F6",
  "F7", "F8", "F9", "F10", "F11", "F12",
]);

function number(value, name, min, max) {
  const result = Number(value);
  if (!Number.isFinite(result) || result < min || result > max) {
    throw new Error(`${name} must be a number between ${min} and ${max}`);
  }
  return Math.round(result);
}

function validateAction(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Action must be an object");
  const requestedType = String(input.type || "");
  const type = requestedType === "screenshot" ? "take_screenshot" : requestedType;
  const definition = ACTION_DEFINITIONS[type];
  if (!definition) throw new Error(`Unsupported computer action: ${type || "missing type"}`);

  const action = { type };
  if (type === "mouse_move") {
    action.x = number(input.x, "x", 0, 100000);
    action.y = number(input.y, "y", 0, 100000);
  } else if (type === "mouse_click") {
    action.button = ["left", "right", "middle"].includes(input.button) ? input.button : "left";
    action.clicks = number(input.clicks ?? 1, "clicks", 1, 3);
    if (input.x !== undefined || input.y !== undefined) {
      if (input.x === undefined || input.y === undefined) throw new Error("Click coordinates must include both x and y");
      action.x = number(input.x, "x", 0, 100000);
      action.y = number(input.y, "y", 0, 100000);
    }
  } else if (type === "mouse_double_click") {
    action.x = input.x === undefined ? null : number(input.x, "x", 0, 100000);
    action.y = input.y === undefined ? null : number(input.y, "y", 0, 100000);
    if ((action.x === null) !== (action.y === null)) throw new Error("Double-click coordinates must include both x and y");
  } else if (type === "mouse_scroll") {
    action.delta = number(input.delta, "delta", -10000, 10000);
  } else if (type === "keyboard_type") {
    action.text = String(input.text ?? "");
    if (!action.text || action.text.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(action.text)) {
      throw new Error("Text must contain between 1 and 2,000 printable characters");
    }
  } else if (type === "keyboard_press") {
    action.key = String(input.key || "").toUpperCase();
    const parts = action.key.split("+");
    const validPart = (part) => ALLOWED_KEYS.has(part) || /^[A-Z0-9]$/.test(part);
    const validModifier = new Set(["CTRL", "ALT", "SHIFT", "WIN"]);
    if (!parts.length || parts.some((part) => !validPart(part)) ||
      parts.slice(0, -1).some((part) => !validModifier.has(part)) ||
      new Set(parts).size !== parts.length) {
      throw new Error(`Unsupported key: ${action.key || "missing key"}`);
    }
  } else if (type === "focus_window") {
    action.title = String(input.title || "").trim();
    if (!action.title || action.title.length > 160 || /[\r\n]/.test(action.title)) throw new Error("A valid window title is required");
    if (/\bmarjin\b/i.test(action.title)) throw new Error("Marjin cannot control its own window");
  } else if (type === "launch_application") {
    action.application = String(input.application || "").toLowerCase();
    if (!/^[\p{L}\p{N} ._+()-]{1,80}$/u.test(action.application) || /cmd|powershell|pwsh|terminal|command prompt|regedit|registry/.test(action.application)) throw new Error("That application is not allowed");
  } else if (type === "open_url") {
    const url = new URL(String(input.url || "").trim());
    if (!["https:", "http:"].includes(url.protocol)) throw new Error("Only HTTP(S) URLs can be opened");
    if (!url.hostname || url.username || url.password) throw new Error("URL must have a host and cannot contain embedded credentials");
    action.url = url.toString();
  } else if (type === "take_screenshot") {
    const allowedReasons = new Set(["agent_context", "user_requested", "window_verification"]);
    const rawReason = String(input.reason || "").trim();
    if (!rawReason || rawReason.length > 200) throw new Error("A short screenshot reason is required");
    action.reason = allowedReasons.has(rawReason) ? rawReason : "agent_context";
  }
  action.risk = definition.risk;
  return action;
}

function requiresConfirmation(action) {
  const validated = validateAction(action);
  return RISK_LEVELS[validated.risk] >= RISK_LEVELS.confirm;
}

module.exports = {
  ACTION_DEFINITIONS,
  APPLICATIONS,
  validateAction,
  requiresConfirmation,
};
