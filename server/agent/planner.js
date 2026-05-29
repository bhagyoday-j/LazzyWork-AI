/**
 * planner.js — sends context to LLM and returns the next browser action
 */

const { SYSTEM_PROMPT, buildUserPrompt } = require("./prompts");
const { alignLlmConfig, formatLlmError } = require("./provider");

const VALID_ACTIONS = new Set(["click", "type", "navigate", "extract", "wait", "search"]);

/**
 * @param {object} params
 * @returns {Promise<{ parsed: object, raw: string }>}
 */
async function planNextStep({ task, step, maxSteps, pageContext, memory, llm }) {
  const aligned = alignLlmConfig(llm || {});
  const { apiKey, baseUrl, model } = aligned;

  if (!apiKey) {
    throw new Error("API key is required. Configure it in extension options.");
  }

  const history = memory.getHistoryForPrompt();
  const userPrompt = buildUserPrompt({
    task,
    step,
    maxSteps,
    pageContext,
    history,
  });

  const raw = await callChatCompletions({
    baseUrl,
    apiKey,
    model,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: userPrompt },
    ],
  });

  const parsed = parseActionJson(raw);
  validateAction(parsed);

  return { parsed, raw };
}

const FETCH_TIMEOUT_MS = 30_000; // 30 s — generous for first-connection TLS handshake
const MAX_RETRIES = 2;

/**
 * fetch() wrapper that aborts after FETCH_TIMEOUT_MS and retries on transient
 * network errors (ECONNRESET, ETIMEDOUT, UND_ERR_CONNECT_TIMEOUT, etc.).
 */
async function fetchWithRetry(url, options, retries = MAX_RETRIES) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url, { ...options, signal: controller.signal });
      clearTimeout(timer);
      return res;
    } catch (err) {
      clearTimeout(timer);
      const isTransient =
        err.name === "AbortError" ||
        /ECONNRESET|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|UND_ERR_SOCKET|fetch failed/i.test(
          err.message + (err.cause?.message || "") + (err.cause?.code || "")
        );

      if (isTransient && attempt < retries) {
        const delay = 1000 * (attempt + 1); // 1 s, 2 s …
        console.warn(
          `[LazzyWork] Network error on attempt ${attempt + 1}/${retries + 1} — retrying in ${delay}ms: ${err.cause?.message || err.message}`
        );
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }

      // Wrap with a friendlier message so the client knows it's connectivity
      const cause = err.cause?.message || err.message;
      throw new Error(
        `Cannot reach ${new URL(url).hostname} — check your internet connection or firewall. (${cause})`
      );
    }
  }
}

async function callChatCompletions({ baseUrl, apiKey, model, messages }) {
  const url = `${baseUrl}/chat/completions`;
  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`,
  };

  if (/openrouter\.ai/i.test(baseUrl)) {
    headers["HTTP-Referer"] = "https://lazzywork-ai.local";
    headers["X-Title"] = "LazzyWork AI";
  }

  const basePayload = {
    model,
    messages,
    temperature: 0.2,
    max_tokens: 800,
  };

  let res = await fetchWithRetry(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      ...basePayload,
      response_format: { type: "json_object" },
    }),
  });

  // Some compatible endpoints reject response_format
  if (!res.ok && res.status === 400) {
    res = await fetchWithRetry(url, {
      method: "POST",
      headers,
      body: JSON.stringify(basePayload),
    });
  }

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(formatLlmError(res.status, errText, { apiKey, baseUrl }));
  }

  const data = await res.json();
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("Empty response from LLM");
  }
  return content;
}

function parseActionJson(text) {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const match = trimmed.match(/\{[\s\S]*\}/);
    if (match) {
      return JSON.parse(match[0]);
    }
    throw new Error("Could not parse JSON from LLM response");
  }
}

function validateAction(obj) {
  if (!obj || typeof obj !== "object") {
    throw new Error("Invalid action: not an object");
  }
  if (!obj.thought) obj.thought = "Proceeding with next step.";
  if (!VALID_ACTIONS.has(obj.action)) {
    throw new Error(`Invalid action: ${obj.action}`);
  }
  if (typeof obj.done !== "boolean") obj.done = false;
  if (obj.selector == null) obj.selector = "";
  if (obj.value == null) obj.value = "";
  if (obj.url == null) obj.url = "";

  if (obj.action === "navigate" && !obj.url) {
    throw new Error("navigate action requires url");
  }
  if ((obj.action === "click" || obj.action === "type") && !obj.selector) {
    throw new Error(`${obj.action} requires selector`);
  }
  if (obj.action === "type" && obj.value === "") {
    throw new Error("type action requires value");
  }
  if (obj.action === "search" && obj.value === "") {
    throw new Error("search action requires value (search query)");
  }
}

module.exports = { planNextStep, parseActionJson, validateAction };
