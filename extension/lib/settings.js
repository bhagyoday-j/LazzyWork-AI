/**
 * Shared settings helpers — chrome.storage.local for API keys & provider config
 */
const LazzySettings = (function () {
  const STORAGE_KEYS = ["apiKey", "baseUrl", "model", "serverUrl", "maxSteps", "providerPreset", "tavilyApiKey"];

  const DEFAULTS = {
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    serverUrl: "http://localhost:3847",
    maxSteps: 20,
    providerPreset: "openai",
    tavilyApiKey: "",
  };

  const PRESETS = {
    openai: {
      label: "OpenAI",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-mini",
    },
    openrouter: {
      label: "OpenRouter",
      baseUrl: "https://openrouter.ai/api/v1",
      model: "openai/gpt-4o-mini",
    },
    groq: {
      label: "Groq",
      baseUrl: "https://api.groq.com/openai/v1",
      model: "llama-3.3-70b-versatile",
    },
    gemini: {
      label: "Gemini",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      model: "gemini-2.0-flash",
    },
    grok: {
      label: "Grok (xAI)",
      baseUrl: "https://api.x.ai/v1",
      model: "grok-2-latest",
    },
    custom: {
      label: "Custom",
      baseUrl: "",
      model: "",
    },
  };

  /**
   * @param {object} input
   * @param {{ keepExistingKey?: boolean }} opts — when true, empty apiKey does not overwrite stored key
   */
  async function save(input, opts = {}) {
    const stored = await chrome.storage.local.get(STORAGE_KEYS);
    const current = {
      apiKey: stored.apiKey || "",
      baseUrl: stored.baseUrl || DEFAULTS.baseUrl,
      model: stored.model || DEFAULTS.model,
      serverUrl: stored.serverUrl || DEFAULTS.serverUrl,
      maxSteps: Number(stored.maxSteps) || DEFAULTS.maxSteps,
      providerPreset: stored.providerPreset || DEFAULTS.providerPreset,
      tavilyApiKey: stored.tavilyApiKey || DEFAULTS.tavilyApiKey,
    };

    const apiKeyRaw = input.apiKey != null ? String(input.apiKey).trim() : current.apiKey;
    const apiKey =
      opts.keepExistingKey && !apiKeyRaw ? current.apiKey : apiKeyRaw;

    let payload = {
      apiKey,
      baseUrl: (input.baseUrl || current.baseUrl || DEFAULTS.baseUrl).replace(/\/$/, ""),
      model: (input.model || current.model || DEFAULTS.model).trim(),
      serverUrl: (input.serverUrl || current.serverUrl || DEFAULTS.serverUrl).replace(/\/$/, ""),
      maxSteps: Math.min(
        50,
        Math.max(1, Number(input.maxSteps ?? current.maxSteps) || DEFAULTS.maxSteps)
      ),
      providerPreset: input.providerPreset || current.providerPreset || DEFAULTS.providerPreset,
      tavilyApiKey: input.tavilyApiKey !== undefined ? String(input.tavilyApiKey).trim() : current.tavilyApiKey,
    };

    const { settings } = alignWithApiKey(payload);
    payload = settings;

    await chrome.storage.local.set(payload);
    return payload;
  }

  function applyPreset(presetId, current = {}) {
    const preset = PRESETS[presetId] || PRESETS.custom;
    if (presetId === "custom") {
      return {
        providerPreset: "custom",
        baseUrl: current.baseUrl || DEFAULTS.baseUrl,
        model: current.model || DEFAULTS.model,
      };
    }
    return {
      providerPreset: presetId,
      baseUrl: preset.baseUrl,
      model: preset.model,
    };
  }

  function maskKey(apiKey) {
    if (!apiKey) return "";
    if (apiKey.length <= 8) return "••••••••";
    return `${apiKey.slice(0, 3)}…${apiKey.slice(-4)}`;
  }

  function hasValidKey(apiKey) {
    return typeof apiKey === "string" && apiKey.trim().length >= 8;
  }

  /** Infer provider from key format (OpenRouter keys start with sk-or-) */
  function detectProviderFromKey(apiKey) {
    const k = (apiKey || "").trim();
    if (k.startsWith("sk-or-") || k.startsWith("sk-or_")) return "openrouter";
    if (k.startsWith("gsk_")) return "groq";
    if (k.startsWith("AIza")) return "gemini";
    if (k.startsWith("xai-")) return "grok";
    return null;
  }

  function isOpenAiBaseUrl(baseUrl) {
    return /api\.openai\.com/i.test(baseUrl || "");
  }

  function isOpenRouterBaseUrl(baseUrl) {
    return /openrouter\.ai/i.test(baseUrl || "");
  }

  function isGroqBaseUrl(baseUrl) {
    return /api\.groq\.com/i.test(baseUrl || "");
  }

  function isGeminiBaseUrl(baseUrl) {
    return /generativelanguage\.googleapis\.com/i.test(baseUrl || "");
  }

  /**
   * Fix base URL / model when key clearly belongs to another provider
   * @param {object} input
   * @returns {{ settings: object, adjusted: boolean, reason?: string }}
   */
  function alignWithApiKey(input) {
    const apiKey = (input.apiKey || "").trim();
    const detected = detectProviderFromKey(apiKey);
    if (!detected) {
      return { settings: input, adjusted: false };
    }

    const preset = applyPreset(detected);
    const baseUrl = (input.baseUrl || DEFAULTS.baseUrl).replace(/\/$/, "");
    let adjusted = false;
    let reason = "";

    if (detected === "openrouter") {
      if (isOpenAiBaseUrl(baseUrl) || !isOpenRouterBaseUrl(baseUrl)) {
        adjusted = true;
        reason =
          "OpenRouter key detected — switched Base URL to openrouter.ai (was pointing at OpenAI).";
      } else if (input.model && !input.model.includes("/")) {
        adjusted = true;
        reason = "OpenRouter model updated to provider/model format (e.g. openai/gpt-4o-mini).";
      }
    }

    if (detected === "groq" && !isGroqBaseUrl(baseUrl)) {
      adjusted = true;
      reason = "Groq key detected — switched Base URL to api.groq.com.";
    }

    if (detected === "gemini" && !isGeminiBaseUrl(baseUrl)) {
      adjusted = true;
      reason = "Gemini key detected — switched Base URL to generativelanguage.googleapis.com.";
    }

    if (detected === "grok" && isOpenAiBaseUrl(baseUrl)) {
      adjusted = true;
      reason = "xAI key detected — switched Base URL to api.x.ai.";
    }

    if (!adjusted) {
      return { settings: input, adjusted: false };
    }

    let model = input.model || preset.model;
    if (detected === "openrouter" && model && !model.includes("/")) {
      model = `openai/${model}`;
    }

    return {
      settings: {
        ...input,
        providerPreset: preset.providerPreset,
        baseUrl: preset.baseUrl,
        model,
      },
      adjusted: true,
      reason,
    };
  }

  async function get() {
    const stored = await chrome.storage.local.get(STORAGE_KEYS);
    const raw = {
      apiKey: stored.apiKey || "",
      baseUrl: stored.baseUrl || DEFAULTS.baseUrl,
      model: stored.model || DEFAULTS.model,
      serverUrl: stored.serverUrl || DEFAULTS.serverUrl,
      maxSteps: Number(stored.maxSteps) || DEFAULTS.maxSteps,
      providerPreset: stored.providerPreset || DEFAULTS.providerPreset,
      tavilyApiKey: stored.tavilyApiKey || DEFAULTS.tavilyApiKey,
    };

    const { settings, adjusted } = alignWithApiKey(raw);
    if (adjusted && settings.apiKey) {
      await chrome.storage.local.set({
        apiKey: settings.apiKey,
        baseUrl: settings.baseUrl,
        model: settings.model,
        providerPreset: settings.providerPreset,
      });
    }
    return settings;
  }

  return {
    DEFAULTS,
    PRESETS,
    STORAGE_KEYS,
    get,
    save,
    applyPreset,
    maskKey,
    hasValidKey,
    detectProviderFromKey,
    alignWithApiKey,
  };
})();
