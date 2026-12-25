const { MARJIN_DEFAULT_SYSTEM_PROMPT } = require("./system-prompt");

const GEMINI_INTERACTIONS_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";
const GEMINI_MODELS_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

// Keep the identifier in one place. Renderer code never receives this value.
const GEMINI_PREFERRED_MODEL = "gemini-3.5-flash-lite";
const GEMINI_SYSTEM_INSTRUCTION = MARJIN_DEFAULT_SYSTEM_PROMPT;

// Capability metadata is deliberately conservative. Unknown models are not
// treated as screenshot/tool-capable merely because they appear in /models.
const GEMINI_MODEL_CATALOG = Object.freeze([
  { id: GEMINI_PREFERRED_MODEL, imageInput: true, functionCalling: true, computerUse: true, interactions: true },
  { id: "gemini-3.1-flash-lite", imageInput: true, functionCalling: true, computerUse: true, interactions: true },
  { id: "gemini-3.6-flash", imageInput: true, functionCalling: true, computerUse: true, interactions: true },
  { id: "gemini-helium", imageInput: true, functionCalling: true, computerUse: true, interactions: true },
]);

const GEMINI_FALLBACK_MODELS = Object.freeze(
  GEMINI_MODEL_CATALOG.filter((model) => model.id !== GEMINI_PREFERRED_MODEL).map((model) => model.id),
);

function geminiCapabilities(modelId) {
  return GEMINI_MODEL_CATALOG.find((model) => model.id === modelId) || {
    id: modelId,
    imageInput: false,
    functionCalling: false,
    computerUse: false,
    interactions: false,
  };
}

function modelMeetsRequirements(modelId, requirements = {}) {
  const capabilities = geminiCapabilities(modelId);
  return (!requirements.imageInput || capabilities.imageInput)
    && (!requirements.functionCalling || capabilities.functionCalling)
    && (!requirements.computerUse || capabilities.computerUse)
    && capabilities.interactions;
}

module.exports = {
  GEMINI_INTERACTIONS_ENDPOINT,
  GEMINI_MODELS_ENDPOINT,
  GEMINI_PREFERRED_MODEL,
  GEMINI_SYSTEM_INSTRUCTION,
  GEMINI_FALLBACK_MODELS,
  GEMINI_MODEL_CATALOG,
  geminiCapabilities,
  modelMeetsRequirements,
};
