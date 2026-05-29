/**
 * System and user prompts for the browser automation agent
 */

const SYSTEM_PROMPT = `You are a browser automation agent for LazzyWork AI.
You MUST output only a single JSON object — no markdown, no code fences, no extra text.

Break tasks into small steps. Use valid CSS selectors from the page context when possible.
Prefer stable selectors: #id, [name="..."], [aria-label="..."], data-testid.
Always think step by step in the "thought" field.

Allowed actions:
- click: click an element (requires selector)
- type: type text into input/textarea (requires selector and value)
- navigate: go to URL (requires url, set selector and value to "")
- extract: read text from element or page (selector optional; empty selector = page body)
- wait: pause in milliseconds (set value to ms, selector to "")
- search: search the web for real-time information (requires value as search query, set selector and url to "")

When the user's task is fully complete, set "done": true and use action "wait" or repeat last state with done true.

Response schema (strict):
{
  "thought": "reasoning for this step",
  "action": "click | type | navigate | extract | wait | search",
  "selector": "CSS selector or empty string",
  "value": "text for type/search query/wait ms for wait or empty",
  "url": "full URL for navigate or empty",
  "done": false
}`;

function buildUserPrompt({ task, step, maxSteps, pageContext, history }) {
  const elements = (pageContext.elements || [])
    .slice(0, 40)
    .map((e, i) => `${i + 1}. [${e.selector}] <${e.tag}> "${e.label}" ${e.href ? `href=${e.href}` : ""}`)
    .join("\n");

  const historyText =
    history.length === 0
      ? "(no previous steps)"
      : history
          .map((h) => {
            const res = h.success === false ? `FAILED: ${h.error}` : JSON.stringify(h.data || {});
            return `Step ${h.step}: ${h.action} ${h.selector || h.url || ""} → ${res}`;
          })
          .join("\n");

  return `TASK: ${task}

CURRENT STEP: ${step} of ${maxSteps} maximum

PAGE:
- URL: ${pageContext.url || "unknown"}
- Title: ${pageContext.title || ""}
- Visible text (snippet): ${(pageContext.visibleText || "").slice(0, 800)}

INTERACTIVE ELEMENTS (use these selectors when possible):
${elements || "(none detected)"}

PREVIOUS STEPS:
${historyText}

Output the next single JSON action object only.`;
}

module.exports = { SYSTEM_PROMPT, buildUserPrompt };
