/**
 * Tab URL helpers — Chrome blocks content scripts on restricted pages
 */
const LazzyTabs = (function () {
  const RESTRICTED_SCHEME = /^(chrome|chrome-extension|edge|about|devtools|view-source):/i;

  function isAutomatableUrl(url) {
    if (!url || typeof url !== "string") return false;
    if (RESTRICTED_SCHEME.test(url)) return false;
    if (/^https?:\/\/chrome\.google\.com\/webstore/i.test(url)) return false;
    return /^https?:\/\//i.test(url);
  }

  function describeUrl(url) {
    if (!url) return "unknown page";
    if (url.startsWith("chrome://")) return "a Chrome settings page (chrome://)";
    if (url.startsWith("chrome-extension://")) return "an extension page";
    if (url.startsWith("edge://")) return "an Edge settings page";
    try {
      return new URL(url).hostname;
    } catch {
      return url.slice(0, 40);
    }
  }

  /** Pull first http(s) URL from natural-language task */
  function extractUrlFromTask(task) {
    if (!task) return null;
    const match = task.match(/https?:\/\/[^\s<>"']+/i);
    return match ? match[0].replace(/[.,;:!?)]+$/, "") : null;
  }

  function restrictedMessage(url) {
    return (
      `Cannot automate ${describeUrl(url)}. ` +
      `Switch to a normal website tab (e.g. google.com), or LazzyWork will open one for you.`
    );
  }

  return {
    isAutomatableUrl,
    describeUrl,
    extractUrlFromTask,
    restrictedMessage,
  };
})();
