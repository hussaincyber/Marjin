const DESTRUCTIVE_WORDS = /\b(delete|remove|uninstall|format|erase|shutdown|restart|purchase|buy|send|message|email|install|password|security|permission|credential)\b/i;

function classifyPrompt(text) {
  const value = String(text || "");
  if (DESTRUCTIVE_WORDS.test(value)) return "sensitive";
  return "normal";
}

function requiresPromptConfirmation(action) {
  return ["confirm", "sensitive"].includes(action?.risk);
}

module.exports = { classifyPrompt, requiresPromptConfirmation };
