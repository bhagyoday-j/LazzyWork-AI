/**
 * LazzyWork AI — background service worker
 * Orchestrates the agent loop: context → backend → execute → observe → repeat
 */

importScripts("lib/tabs.js");

const DEFAULT_SERVER = "http://localhost:3847";
const FALLBACK_START_URL = "https://www.google.com";
const DEFAULT_MAX_STEPS = 20;
const ACTION_RETRY = 2;

/** @type {Map<string, { abort: boolean }>} */
const activeTasks = new Map();

/** Long-lived side panel connections */
const panelPorts = new Set();

function isPanelPort(name) {
  return name === "panel" || name === "popup";
}

chrome.runtime.onInstalled.addListener(() => {
  setupSidePanel();
});

chrome.runtime.onStartup.addListener(() => {
  setupSidePanel();
});

function setupSidePanel() {
  if (!chrome.sidePanel) return;
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  chrome.sidePanel.setOptions({ path: "sidepanel.html", enabled: true }).catch(() => {});
}

async function openSidePanel(windowId) {
  if (!chrome.sidePanel?.open) return;
  try {
    await chrome.sidePanel.setOptions({ path: "sidepanel.html", enabled: true });
    await chrome.sidePanel.open({ windowId });
  } catch (err) {
    console.warn("[LazzyWork] sidePanel.open:", err);
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (!isPanelPort(port.name)) return;
  panelPorts.add(port);
  port.onDisconnect.addListener(() => panelPorts.delete(port));
  port.onMessage.addListener((msg) => {
    if (msg.type === "startTask") {
      handleStartTask(msg.task, msg.settings, port);
    } else if (msg.type === "stopTask") {
      stopAllTasks();
    } else if (msg.type === "manualClickConfirm") {
      // User confirmed they clicked the element manually
      for (const state of activeTasks.values()) {
        state.manualClickDone = true;
      }
    }
  });
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === "stopTask") {
    stopAllTasks();
    sendResponse({ ok: true });
    return true;
  }
  if (msg.type === "openSidePanel") {
    chrome.windows.getCurrent().then((win) => {
      if (win?.id != null) openSidePanel(win.id);
    });
    sendResponse({ ok: true });
    return true;
  }
  if (msg.type === "getAgentState") {
    sendResponse({ running: activeTasks.size > 0 });
    return true;
  }
  return false;
});

function stopAllTasks() {
  for (const state of activeTasks.values()) {
    state.abort = true;
  }
}

function broadcast(message) {
  if (panelPorts.size > 0) {
    for (const port of panelPorts) {
      try {
        port.postMessage(message);
      } catch {
        panelPorts.delete(port);
      }
    }
    return;
  }
  chrome.runtime.sendMessage(message).catch(() => {});
}

function notifyProgress(payload) {
  broadcast({ type: "progress", ...payload });
  chrome.storage.session?.set?.({
    agentRunning: true,
    lastThought: payload.thought || "",
    lastStep: payload.step != null ? `${payload.step} / ${payload.maxSteps || DEFAULT_MAX_STEPS}` : "",
  });
}

function notifyComplete(payload) {
  broadcast({ type: "complete", ...payload });
  chrome.storage.session?.set?.({ agentRunning: false });
}

function notifyError(message) {
  broadcast({ type: "error", message });
  chrome.storage.session?.set?.({ agentRunning: false });
}

async function handleStartTask(task, settings, port) {
  const taskId = `task-${Date.now()}`;
  const state = { abort: false };
  activeTasks.set(taskId, state);

  const maxSteps = settings.maxSteps || DEFAULT_MAX_STEPS;
  const serverUrl = (settings.serverUrl || DEFAULT_SERVER).replace(/\/$/, "");
  const history = [];

  try {
    let tab = (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
    if (!tab?.id) {
      notifyError("No active tab found.");
      return;
    }

    const tabReady = await ensureAutomatableTab(tab, task);
    if (!tabReady.ok) {
      notifyError(tabReady.message);
      return;
    }
    tab = tabReady.tab;

    if (tab.windowId != null) {
      await openSidePanel(tab.windowId);
    }

    notifyProgress({
      status: "Planning first step…",
      statusKind: "running",
      step: 0,
      maxSteps,
      thought: "Analyzing your task and the current page…",
      log: tabReady.log || "Agent started",
      pageUrl: tab.url,
    });

    for (let step = 1; step <= maxSteps; step++) {
      if (state.abort) {
        notifyComplete({ success: false, message: "Stopped by user." });
        return;
      }

      await ensureContentScript(tab.id);
      const pageContext = await getPageContext(tab.id);
      if (state.abort) return;

      const freshTab = await chrome.tabs.get(tab.id);
      if (freshTab?.url) tab.url = freshTab.url;

      const body = {
        task,
        step,
        maxSteps,
        history,
        pageContext,
        llm: {
          apiKey: settings.apiKey,
          baseUrl: settings.baseUrl,
          model: settings.model,
        },
        tavilyApiKey: settings.tavilyApiKey || "",
      };

      let plan;
      try {
        plan = await fetchNextStep(serverUrl, body);
      } catch (err) {
        notifyError(formatBackendError(err));
        return;
      }

      if (state.abort) return;

      const { thought, action, selector, value, url, done, searchResult, searchError } = plan;

      notifyProgress({
        status: `Step ${step}: ${action}`,
        statusKind: "running",
        step,
        maxSteps,
        thought: thought || "—",
        log: `${action}${selector ? ` → ${selector}` : ""}${url ? ` → ${url}` : ""}`,
        pageUrl: pageContext.url || tab.url,
      });

      if (done) {
        history.push({ step, plan, result: { success: true, message: "Task marked complete." } });
        notifyComplete({
          success: true,
          thought: thought || "Done.",
          message: thought || "Task completed successfully.",
        });
        return;
      }

      let result = await executeAction(tab.id, plan, state);
      let attempts = 0;
      while (!result.success && attempts < ACTION_RETRY && !state.abort) {
        attempts++;
        notifyProgress({
          status: `Retry ${attempts}/${ACTION_RETRY}`,
          statusKind: "running",
          step,
          maxSteps,
          thought,
          log: `Retry: ${result.error}`,
        });
        await sleep(500);
        result = await executeAction(tab.id, plan, state);
      }

      // If a click still failed after all retries, ask the user to click manually
      if (!result.success && action === "click" && !state.abort) {
        const manualResult = await requestManualClick(tab.id, selector, state, step, maxSteps, thought);
        if (manualResult.aborted) {
          notifyComplete({ success: false, message: "Stopped by user." });
          return;
        }
        result = manualResult;
      }

      history.push({ step, plan, result });

      if (!result.success && action !== "wait") {
        notifyProgress({
          log: `Action failed: ${result.error}`,
        });
      }

      // Refresh tab reference after navigate
      if (action === "navigate" && result.success) {
        await sleep(1500);
        const updated = await chrome.tabs.get(tab.id);
        if (updated?.url) pageContext.url = updated.url;
      } else {
        // Small inter-step delay to avoid hammering rate-limited APIs
        await sleep(800);
      }
    }

    notifyComplete({
      success: false,
      message: `Reached maximum steps (${maxSteps}).`,
      thought: "Step limit reached. Try a simpler task or increase max steps in options.",
    });
  } catch (err) {
    console.error("[LazzyWork]", err);
    notifyError(err.message || String(err));
  } finally {
    activeTasks.delete(taskId);
  }
}

/**
 * When the agent cannot click an element automatically, highlight it and
 * ask the user to click it manually, then wait for confirmation.
 */
async function requestManualClick(tabId, selector, state, step, maxSteps, thought) {
  // Highlight the target element so the user can see it
  try {
    await sendToTab(tabId, { type: "highlightForManualClick", selector });
  } catch {
    // best-effort — page may have navigated
  }

  broadcast({
    type: "manualClickRequired",
    selector,
    step,
    maxSteps,
    thought,
  });

  // Poll until the user confirms or the task is aborted
  return new Promise((resolve) => {
    const checkInterval = setInterval(() => {
      if (state.abort) {
        clearInterval(checkInterval);
        resolve({ aborted: true, success: false, error: "Aborted" });
        return;
      }
      if (state.manualClickDone) {
        clearInterval(checkInterval);
        state.manualClickDone = false;
        // Remove highlight
        sendToTab(tabId, { type: "removeHighlight", selector }).catch(() => {});
        broadcast({ type: "manualClickDone" });
        resolve({ success: true, data: { manualClick: true, selector } });
      }
    }, 300);
  });
}

async function fetchNextStep(serverUrl, body) {
  const res = await fetch(`${serverUrl}/agent/step`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `HTTP ${res.status}`);
  }

  return res.json();
}

/**
 * chrome:// and similar pages cannot run content scripts — navigate to a real site first
 */
async function ensureAutomatableTab(tab, task) {
  if (LazzyTabs.isAutomatableUrl(tab.url)) {
    return { ok: true, tab, log: "Agent started" };
  }

  const targetUrl = LazzyTabs.extractUrlFromTask(task) || FALLBACK_START_URL;

  // tabs.update works even from chrome://newtab
  try {
    await chrome.tabs.update(tab.id, { url: targetUrl });
    await waitForTabLoad(tab.id);
    const updated = await chrome.tabs.get(tab.id);
    if (LazzyTabs.isAutomatableUrl(updated.url)) {
      return {
        ok: true,
        tab: updated,
        log: `Opened ${new URL(targetUrl).hostname} (can't automate ${LazzyTabs.describeUrl(tab.url)})`,
      };
    }
  } catch (err) {
    return { ok: false, message: `${LazzyTabs.restrictedMessage(tab.url)} (${err.message})` };
  }

  // Try another open tab in this window
  const others = await chrome.tabs.query({ currentWindow: true });
  const candidate = others.find((t) => t.id !== tab.id && LazzyTabs.isAutomatableUrl(t.url));
  if (candidate?.id) {
    await chrome.tabs.update(candidate.id, { active: true });
    return {
      ok: true,
      tab: candidate,
      log: `Switched to ${LazzyTabs.describeUrl(candidate.url)}`,
    };
  }

  return {
    ok: false,
    message: LazzyTabs.restrictedMessage(tab.url),
  };
}

async function waitForTabLoad(tabId, timeoutMs = 20000) {
  const tab = await chrome.tabs.get(tabId);
  if (tab.status === "complete" && LazzyTabs.isAutomatableUrl(tab.url)) {
    await sleep(400);
    return;
  }

  await new Promise((resolve) => {
    const timeout = setTimeout(resolve, timeoutMs);
    const listener = (updatedTabId, info) => {
      if (updatedTabId !== tabId) return;
      if (info.status === "complete") {
        clearTimeout(timeout);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
  await sleep(400);
}

function isRestrictedTabError(message) {
  return /cannot access a chrome:\/\//i.test(message || "");
}

async function ensureContentScript(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (!LazzyTabs.isAutomatableUrl(tab.url)) {
    throw new Error(LazzyTabs.restrictedMessage(tab.url));
  }

  try {
    await sendToTab(tabId, { type: "ping" });
    return;
  } catch (err) {
    if (isRestrictedTabError(err.message)) throw err;
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ["content.js"],
      });
      await sleep(200);
    } catch (scriptErr) {
      throw new Error(
        isRestrictedTabError(scriptErr.message)
          ? LazzyTabs.restrictedMessage(tab.url)
          : scriptErr.message
      );
    }
  }
}

async function getPageContext(tabId) {
  try {
    await ensureContentScript(tabId);
    const response = await sendToTab(tabId, { type: "getPageContext" });
    return response || { url: "", title: "", elements: [] };
  } catch {
    return { url: "", title: "", elements: [], error: "Could not read page. Try refreshing the tab." };
  }
}

async function executeAction(tabId, plan, state) {
  if (state.abort) return { success: false, error: "Aborted" };

  const { action, selector, value, url, searchResult, searchError } = plan;

  if (action === "navigate") {
    if (!url) return { success: false, error: "Navigate requires url" };
    await chrome.tabs.update(tabId, { url });
    return { success: true, data: { url } };
  }

  try {
    await ensureContentScript(tabId);
    const response = await sendToTab(tabId, {
      type: "executeAction",
      action,
      selector,
      value,
      url,
      searchResult,
      searchError,
    });
    return response || { success: false, error: "No response from content script" };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function sendToTab(tabId, message) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(response);
    });
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

setupSidePanel();

function formatBackendError(err) {
  const raw = err?.message || String(err);
  try {
    const outer = JSON.parse(raw);
    const inner = typeof outer.error === "string" ? outer.error : raw;
    if (inner.includes("OpenRouter") || inner.includes("openrouter.ai")) {
      return inner;
    }
    if (inner.includes("invalid_api_key") || inner.includes("Incorrect API key")) {
      if (inner.includes("platform.openai.com") && inner.includes("sk-or-")) {
        return (
          "OpenRouter API key was sent to OpenAI by mistake. " +
          "In settings choose Provider: OpenRouter and Base URL: https://openrouter.ai/api/v1 — then Save and reload the extension."
        );
      }
      return inner.replace(/\\n/g, " ").slice(0, 400);
    }
    return inner.slice(0, 400);
  } catch {
    if (raw.includes("sk-or-") && raw.includes("platform.openai.com")) {
      return (
        "OpenRouter API key was sent to OpenAI. Set Provider to OpenRouter and Base URL to https://openrouter.ai/api/v1"
      );
    }
    if (/fetch failed|ECONNREFUSED/i.test(raw)) {
      return `Cannot reach backend. Is the server running? (npm start) — ${raw}`;
    }
    return raw.slice(0, 400);
  }
}
