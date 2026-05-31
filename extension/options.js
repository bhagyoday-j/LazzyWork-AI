/**
 * LazzyWork AI — options page: persist API key and provider settings
 */

const fields = {
  providerPreset: document.getElementById("provider-preset"),
  apiKey: document.getElementById("api-key"),
  baseUrl: document.getElementById("base-url"),
  model: document.getElementById("model"),
  tavilyApiKey: document.getElementById("tavily-api-key"),
  serverUrl: document.getElementById("server-url"),
  maxSteps: document.getElementById("max-steps"),
  toggleKey: document.getElementById("toggle-key"),
  toggleTavilyKey: document.getElementById("toggle-tavily-key"),
};

const saveStatus = document.getElementById("save-status");
const keyHint = document.getElementById("key-hint");
const form = document.getElementById("settings-form");

async function loadSettings() {
  const stored = await LazzySettings.get();

  fields.providerPreset.value = stored.providerPreset;
  fields.baseUrl.value = stored.baseUrl;
  fields.model.value = stored.model;
  fields.tavilyApiKey.value = "";
  if (stored.tavilyApiKey) {
    fields.tavilyApiKey.placeholder = `Saved (${LazzySettings.maskKey(stored.tavilyApiKey)}) — paste to replace`;
  } else {
    fields.tavilyApiKey.placeholder = "tvly-… (optional)";
  }
  fields.serverUrl.value = stored.serverUrl;
  fields.maxSteps.value = stored.maxSteps;

  fields.apiKey.value = "";
  if (stored.apiKey) {
    fields.apiKey.placeholder = `Saved (${LazzySettings.maskKey(stored.apiKey)}) — paste to replace`;
    keyHint.textContent = "Key is stored. Leave blank to keep it; paste a new key to replace.";
  } else {
    fields.apiKey.placeholder = "sk-… / sk-or-… / gsk_… / AIza… / xai-…";
    keyHint.textContent = "Enter your API key and click Save.";
  }
}

fields.providerPreset.addEventListener("change", () => {
  const applied = LazzySettings.applyPreset(fields.providerPreset.value, {
    baseUrl: fields.baseUrl.value,
    model: fields.model.value,
  });
  if (applied.baseUrl) fields.baseUrl.value = applied.baseUrl;
  if (applied.model) fields.model.value = applied.model;
});

fields.toggleKey.addEventListener("click", () => {
  const show = fields.apiKey.type === "password";
  fields.apiKey.type = show ? "text" : "password";
  fields.toggleKey.textContent = show ? "Hide" : "Show";
});

fields.toggleTavilyKey.addEventListener("click", () => {
  const show = fields.tavilyApiKey.type === "password";
  fields.tavilyApiKey.type = show ? "text" : "password";
  fields.toggleTavilyKey.textContent = show ? "Hide" : "Show";
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();

  const apiKeyInput = fields.apiKey.value.trim();
  const tavilyApiKeyInput = fields.tavilyApiKey.value.trim();
  const payload = {
    providerPreset: fields.providerPreset.value,
    baseUrl: fields.baseUrl.value.trim(),
    model: fields.model.value.trim(),
    tavilyApiKey: tavilyApiKeyInput || undefined,
    serverUrl: fields.serverUrl.value.trim(),
    maxSteps: fields.maxSteps.value,
  };

  if (apiKeyInput) {
    if (!LazzySettings.hasValidKey(apiKeyInput)) {
      saveStatus.textContent = "API key must be at least 8 characters.";
      saveStatus.style.color = "#dc2626";
      return;
    }
    payload.apiKey = apiKeyInput;
  }

  const saved = await LazzySettings.save(payload, { keepExistingKey: !apiKeyInput });

  if (!LazzySettings.hasValidKey(saved.apiKey)) {
    saveStatus.textContent = "Add an API key to run tasks.";
    saveStatus.style.color = "#dc2626";
    return;
  }

  fields.apiKey.value = "";
  fields.apiKey.placeholder = `Saved (${LazzySettings.maskKey(saved.apiKey)}) — paste to replace`;
  fields.tavilyApiKey.value = "";
  if (saved.tavilyApiKey) {
    fields.tavilyApiKey.placeholder = `Saved (${LazzySettings.maskKey(saved.tavilyApiKey)}) — paste to replace`;
  } else {
    fields.tavilyApiKey.placeholder = "tvly-… (optional)";
  }
  saveStatus.textContent = "Saved!";
  saveStatus.style.color = "#16a34a";
  setTimeout(() => {
    saveStatus.textContent = "";
  }, 2500);
});

loadSettings();
