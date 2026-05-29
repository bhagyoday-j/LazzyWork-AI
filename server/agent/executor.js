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

module.exports = { formatStepResponse };
