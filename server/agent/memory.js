/**
 * Session memory — stores action history for the agent loop
 */

class SessionMemory {
  constructor() {
    /** @type {Array<{ step: number, raw?: string, action?: object, result?: object }>} */
    this.history = [];
    this.createdAt = Date.now();
  }

  /**
   * Replace history from extension (source of truth during a run)
   * @param {Array<{ step: number, plan: object, result: object }>} entries
   */
  replaceHistory(entries) {
    if (!Array.isArray(entries)) return;
    this.history = entries.map((e) => ({
      step: e.step,
      action: e.plan,
      result: e.result,
    }));
  }

  recordStep(step, raw, parsed) {
    const existing = this.history.findIndex((h) => h.step === step);
    const entry = { step, raw, action: parsed };
    if (existing >= 0) {
      this.history[existing] = entry;
    } else {
      this.history.push(entry);
    }
  }

  getHistoryForPrompt() {
    return this.history.map((h) => {
      const action = h.action || {};
      const result = h.result || {};
      return {
        step: h.step,
        thought: action.thought,
        action: action.action,
        selector: action.selector,
        value: action.value,
        url: action.url,
        success: result.success,
        error: result.error,
        data: result.data,
      };
    });
  }

  clear() {
    this.history = [];
  }
}

module.exports = { SessionMemory };
