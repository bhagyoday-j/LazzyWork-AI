/**
 * LazzyWork AI — content script
 * DOM automation: click, type, extract, wait, highlight
 */

(function () {
  const HIGHLIGHT_CLASS = "lazzywork-highlight";
  const HIGHLIGHT_STYLE_ID = "lazzywork-styles";

  injectStyles();

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    handleMessage(message)
      .then(sendResponse)
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  });

  async function handleMessage(message) {
    switch (message.type) {
      case "ping":
        return { success: true, pong: true };
      case "getPageContext":
        return getPageContext();
      case "executeAction":
        return executeAction(message);
      case "highlightForManualClick": {
        const el = queryElement(message.selector);
        if (!el) return { success: false, error: `Element not found: ${message.selector}` };
        el.scrollIntoView({ block: "center", behavior: "smooth" });
        highlight(el);
        // Add a persistent pulsing ring so the user can't miss it
        el.classList.add("lazzywork-manual-target");
        return { success: true };
      }
      case "removeHighlight": {
        const el = queryElement(message.selector);
        if (el) {
          el.classList.remove(HIGHLIGHT_CLASS, "lazzywork-manual-target");
        }
        return { success: true };
      }
      default:
        return { success: false, error: `Unknown message type: ${message.type}` };
    }
  }

  function injectStyles() {
    if (document.getElementById(HIGHLIGHT_STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = HIGHLIGHT_STYLE_ID;
    style.textContent = `
      .${HIGHLIGHT_CLASS} {
        outline: 3px solid #4f7df5 !important;
        outline-offset: 2px !important;
        background-color: rgba(79, 125, 245, 0.12) !important;
        transition: outline 0.2s ease;
      }
      .lazzywork-manual-target {
        outline: 3px solid #f59e0b !important;
        outline-offset: 3px !important;
        background-color: rgba(245, 158, 11, 0.15) !important;
        animation: lazzywork-pulse-ring 1.2s ease-in-out infinite !important;
      }
      @keyframes lazzywork-pulse-ring {
        0%, 100% { outline-color: #f59e0b; outline-width: 3px; }
        50%       { outline-color: #fbbf24; outline-width: 5px; }
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function getPageContext() {
    const elements = collectInteractiveElements();
    return {
      url: location.href,
      title: document.title,
      elements,
      visibleText: getVisibleTextSnippet(2000),
    };
  }

  function getVisibleTextSnippet(maxLen) {
    const body = document.body;
    if (!body) return "";
    const text = (body.innerText || "").replace(/\s+/g, " ").trim();
    return text.slice(0, maxLen);
  }

  function collectInteractiveElements() {
    const selectors = [
      "a[href]",
      "button",
      "input:not([type=hidden])",
      "textarea",
      "select",
      "[role=button]",
      "[onclick]",
      "[contenteditable=true]",
    ];
    const seen = new Set();
    const out = [];

    for (const sel of selectors) {
      try {
        document.querySelectorAll(sel).forEach((el) => {
          if (seen.has(el) || !isVisible(el)) return;
          seen.add(el);
          const descriptor = describeElement(el);
          if (descriptor) out.push(descriptor);
        });
      } catch {
        /* invalid selector in old browsers */
      }
    }

    return out.slice(0, 80);
  }

  function isVisible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    const style = window.getComputedStyle(el);
    return style.visibility !== "hidden" && style.display !== "none" && style.opacity !== "0";
  }

  function describeElement(el) {
    const tag = el.tagName.toLowerCase();
    const id = el.id ? `#${el.id}` : "";
    const classes = el.className && typeof el.className === "string"
      ? "." + el.className.trim().split(/\s+/).slice(0, 3).join(".")
      : "";
    let selector = tag + id + classes;
    if (el.name) selector = `${tag}[name="${el.name}"]`;
    if (el.id) selector = `#${CSS.escape(el.id)}`;

    const label =
      el.getAttribute("aria-label") ||
      el.getAttribute("placeholder") ||
      el.getAttribute("title") ||
      el.getAttribute("name") ||
      (el.innerText || el.value || "").trim().slice(0, 60);

    const type = el.getAttribute("type") || tag;
    
    // Get element position
    const rect = el.getBoundingClientRect();
    const position = { x: Math.round(rect.left), y: Math.round(rect.top) };
    
    // Get element state
    const disabled = el.disabled || el.getAttribute("aria-disabled") === "true" || el.getAttribute("disabled") !== null;
    const readonly = el.readOnly || el.getAttribute("readonly") !== null;
    
    // Get associated label for form elements
    let associatedLabel = "";
    if (el.labels && el.labels.length > 0) {
      associatedLabel = el.labels[0].innerText || el.labels[0].textContent || "";
    }
    
    // Get validation message if any
    let validationMsg = el.validationMessage || "";
    if (el.getAttribute("aria-invalid") === "true") {
      const errorEl = document.querySelector(`[aria-describedby="${el.id}-error"]`);
      if (errorEl) validationMsg = errorEl.textContent || "";
    }

    return {
      selector: buildBestSelector(el),
      tag,
      type,
      label: label || "",
      href: el.href || "",
      position,
      disabled,
      readonly,
      associatedLabel,
      validationMsg,
    };
  }

  function buildBestSelector(el) {
    if (el.id) return `#${CSS.escape(el.id)}`;
    if (el.name) return `${el.tagName.toLowerCase()}[name="${CSS.escape(el.name)}"]`;
    const testId = el.getAttribute("data-testid");
    if (testId) return `[data-testid="${CSS.escape(testId)}"]`;
    const aria = el.getAttribute("aria-label");
    if (aria) {
      const escaped = aria.replace(/"/g, '\\"');
      return `${el.tagName.toLowerCase()}[aria-label="${escaped}"]`;
    }
    const path = [];
    let node = el;
    while (node && node.nodeType === 1 && path.length < 4) {
      let part = node.tagName.toLowerCase();
      if (node.id) {
        path.unshift(`#${CSS.escape(node.id)}`);
        break;
      }
      const parent = node.parentElement;
      if (parent) {
        const siblings = [...parent.children].filter((c) => c.tagName === node.tagName);
        if (siblings.length > 1) {
          const idx = siblings.indexOf(node) + 1;
          part += `:nth-of-type(${idx})`;
        }
      }
      path.unshift(part);
      node = parent;
    }
    return path.join(" > ");
  }

  async function executeAction({ action, selector, value, url, searchResult, searchError }) {
    console.log("[LazzyWork] action:", action, selector, value);

    switch (action) {
      case "click":
        return click(selector);
      case "type":
        return type(selector, value);
      case "extract":
        return extract(selector);
      case "wait":
        return wait(Number(value) || 1000);
      case "scroll":
        return scroll(selector, value);
      case "navigate":
        if (url) {
          window.location.href = url;
          return { success: true, data: { url } };
        }
        return { success: false, error: "navigate requires url in plan" };
      case "search":
        // Search is handled server-side, just return the result
        if (searchError) {
          return { success: false, error: searchError };
        }
        if (searchResult) {
          return { success: true, data: { searchResult } };
        }
        return { success: false, error: "search action requires searchResult from server" };
      default:
        return { success: false, error: `Unknown action: ${action}` };
    }
  }

  function click(selector) {
    const el = queryElement(selector);
    if (!el) return { success: false, error: `Element not found: ${selector}` };
    highlight(el);
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.focus?.();
    el.click();
    removeHighlightLater(el);
    return { success: true, data: { clicked: selector, text: (el.innerText || "").slice(0, 200) } };
  }

  function type(selector, value) {
    const el = queryElement(selector);
    if (!el) return { success: false, error: `Element not found: ${selector}` };
    highlight(el);
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.focus?.();

    const text = value != null ? String(value) : "";
    if (el.isContentEditable) {
      el.textContent = text;
    } else {
      el.value = text;
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    removeHighlightLater(el);
    return { success: true, data: { typed: text.length, selector } };
  }

  function extract(selector) {
    const el = selector ? queryElement(selector) : document.body;
    if (selector && !el) return { success: false, error: `Element not found: ${selector}` };
    const text = getText(el);
    return { success: true, data: { text } };
  }

  function getText(el) {
    if (!el) return "";
    return (el.innerText || el.textContent || el.value || "").trim();
  }

  async function wait(ms) {
    const duration = Math.min(Math.max(ms, 100), 10000);
    await new Promise((r) => setTimeout(r, duration));
    return { success: true, data: { waited: duration } };
  }

  function scroll(selector, value) {
    if (selector) {
      const el = queryElement(selector);
      if (!el) return { success: false, error: `Element not found: ${selector}` };
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      return { success: true, data: { scrolledTo: selector } };
    } else {
      const scrollBy = parseInt(value) || 300;
      window.scrollBy({ top: scrollBy, behavior: "smooth" });
      return { success: true, data: { scrolledBy: scrollBy } };
    }
  }

  function queryElement(selector) {
    if (!selector) return null;
    try {
      return document.querySelector(selector);
    } catch {
      console.warn("[LazzyWork] Invalid selector:", selector);
      return null;
    }
  }

  function highlight(el) {
    el.classList.add(HIGHLIGHT_CLASS);
  }

  function removeHighlightLater(el) {
    setTimeout(() => el.classList.remove(HIGHLIGHT_CLASS), 1200);
  }
})();
