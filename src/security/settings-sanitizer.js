const PRIVATE_SETTING_KEYS = /^(?:api[_-]?key|client[_-]?secret|access[_-]?token|refresh[_-]?token|id[_-]?token|oauth[_-]?token|bearer[_-]?token|token|credentials?|secrets?|password|authorization|apiKeys|oauthTokens)$/i;

function stripSensitiveSettings(value) {
  if (Array.isArray(value)) return value.map(stripSensitiveSettings);
  if (!value || typeof value !== "object") return value;
  const output = {};
  for (const [key, item] of Object.entries(value)) {
    if (PRIVATE_SETTING_KEYS.test(key)) continue;
    output[key] = stripSensitiveSettings(item);
  }
  return output;
}

module.exports = { stripSensitiveSettings, PRIVATE_SETTING_KEYS };
