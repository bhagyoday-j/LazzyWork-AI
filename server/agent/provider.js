/**
 * Align LLM endpoint with API key format (e.g. OpenRouter keys sent to wrong host)
 */

function detectProviderFromKey(apiKey) {
  const k = (apiKey || "").trim();
  if (k.startsWith("sk-or-") || k.startsWith("sk-or_")) return "openrouter";
  if (k.startsWith("gsk_")) return "groq";
  if (k.startsWith("AIza")) return "gemini";
  if (k.startsWith("xai-")) return "grok";
  return null;
}

function alignLlmConfig(llm) {
  const apiKey = (llm.apiKey || "").trim();
  const detected = detectProviderFromKey(apiKey);
  const baseUrl = (llm.baseUrl || "https://api.openai.com/v1").replace(/\/$/, "");
  let model = llm.model || "gpt-4o-mini";

  if (detected === "openrouter") {
    const fixedBase = "https://openrouter.ai/api/v1";
    if (/api\.openai\.com/i.test(baseUrl) || !/openrouter\.ai/i.test(baseUrl)) {
      if (model && !model.includes("/")) model = `openai/${model}`;
      return { apiKey, baseUrl: fixedBase, model: model || "openai/gpt-4o-mini" };
    }
    if (model && !model.includes("/")) model = `openai/${model}`;
    return { apiKey, baseUrl, model };
  }

  if (detected === "groq") {
    const fixedBase = "https://api.groq.com/openai/v1";
    if (!/api\.groq\.com/i.test(baseUrl)) {
      return {
        apiKey,
        baseUrl: fixedBase,
        model: model || "llama-3.3-70b-versatile",
      };
    }
    return { apiKey, baseUrl, model };
  }

  if (detected === "gemini") {
    const fixedBase = "https://generativelanguage.googleapis.com/v1beta/openai";
    if (!/generativelanguage\.googleapis\.com/i.test(baseUrl)) {
      return {
        apiKey,
        baseUrl: fixedBase,
        model: model || "gemini-2.0-flash",
      };
    }
    return { apiKey, baseUrl, model };
  }

  if (detected === "grok" && /api\.openai\.com/i.test(baseUrl)) {
    return {
      apiKey,
      baseUrl: "https://api.x.ai/v1",
      model: model.includes("grok") ? model : "grok-2-latest",
    };
  }

  return { apiKey, baseUrl, model };
}

function formatLlmError(status, bodyText, llm) {
  let message = `LLM API error (${status})`;
  try {
    const parsed = JSON.parse(bodyText);
    const apiMsg = parsed.error?.message || parsed.message;
    if (apiMsg) message = apiMsg;
  } catch {
    if (bodyText) message = bodyText.slice(0, 300);
  }

  const key = (llm.apiKey || "").trim();
  const baseUrl = llm.baseUrl || "";

  if (status === 401) {
    if (key.startsWith("sk-or-") && /api\.openai\.com/i.test(baseUrl)) {
      message +=
        " Your key is from OpenRouter — set Base URL to https://openrouter.ai/api/v1 and pick provider OpenRouter.";
    } else if (key.startsWith("gsk_") && !/api\.groq\.com/i.test(baseUrl)) {
      message +=
        " Your key is from Groq — set Base URL to https://api.groq.com/openai/v1 and pick provider Groq.";
    } else if (key.startsWith("AIza") && !/generativelanguage\.googleapis\.com/i.test(baseUrl)) {
      message +=
        " Your key is from Google Gemini — set Base URL to https://generativelanguage.googleapis.com/v1beta/openai and pick provider Google Gemini.";
    } else {
      message += " Check that your API key is valid and matches the Base URL provider.";
    }
  }

  return message;
}

module.exports = { alignLlmConfig, formatLlmError, detectProviderFromKey };
