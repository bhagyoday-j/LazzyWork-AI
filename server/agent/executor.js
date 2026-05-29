/**
 * executor.js — shapes planner output for the Chrome extension
 */

/**
 * Pass the validated JSON step back to the extension unchanged
 * @param {object} parsed
 */
function formatStepResponse(parsed) {
  return {
    thought: parsed.thought || "",
    action: parsed.action,
    selector: parsed.selector || "",
    value: parsed.value != null ? String(parsed.value) : "",
    url: parsed.url || "",
    done: Boolean(parsed.done),
  };
}

/**
 * Handle web search using Tavily API
 * @param {string} query - Search query
 * @param {string} tavilyApiKey - Tavily API key
 * @returns {Promise<{ answer: string, sources: Array<{ title: string, url: string, snippet: string }> }>}
 */
async function handleSearch(query, tavilyApiKey) {
  if (!tavilyApiKey) {
    throw new Error("Tavily API key is required for search. Configure it in extension options.");
  }

  const res = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: tavilyApiKey,
      query,
      max_results: 3,
      include_answer: true,
      include_raw_content: false,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Tavily API error (${res.status}): ${errText}`);
  }

  const data = await res.json();
  
  return {
    answer: data.answer || "",
    sources: (data.results || []).slice(0, 3).map((r) => ({
      title: r.title || "",
      url: r.url || "",
      snippet: (r.content || "").slice(0, 200),
    })),
  };
}

module.exports = { formatStepResponse, handleSearch };
