/**
 * LazzyWork AI — popup UI controller
 */

const $ = (id) => document.getElementById(id);

const els = {
  prompt: $("task-prompt"),
  runBtn: $("run-task"),
  stopBtn: $("stop-task"),
  status: $("status-text"),
  step: $("step-text"),
  thought: $("thought-text"),
  log: $("activity-log"),
  apiDetails: $("api-details"),
  apiBadge: $("api-key-badge"),
  providerPreset: $("provider-preset"),
  apiKey: $("api-key"),
  baseUrl: $("base-url"),
  model: $("model"),
  saveApiBtn: $("save-api"),
  apiSaveStatus: $("api-save-status"),
  toggleKey: $("toggle-key"),
  tabWarning: $("tab-warning"),
};

let port = null;

function logActivity(message) {
  const li = document.createElement("li");
  const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  li.innerHTML = `<span class="time">${time}</span>${escapeHtml(message)}`;
  els.log.prepend(li);
  while (els.log.children.length > 30) {
    els.log.removeChild(els.log.lastChild);
  }
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function setStatus(text, kind = "") {
  els.status.textContent = text;
  els.status.parentElement.className = `status-row status-${kind}`.trim();
}

function setRunning(running) {
  els.runBtn.disabled = running;
  els.runBtn.classList.toggle("hidden", running);
  els.stopBtn.classList.toggle("hidden", !running);
  els.prompt.disabled = running;
}

function updateKeyBadge(settings) {
  const hasKey = LazzySettings.hasValidKey(settings.apiKey);
  els.apiBadge.classList.remove("hidden");
  if (hasKey) {
    els.apiBadge.textContent = LazzySettings.maskKey(settings.apiKey);
    els.apiBadge.className = "api-badge api-badge-ok";
    els.apiDetails.open = false;
  } else {
    els.apiBadge.textContent = "Required";
    els.apiBadge.className = "api-badge api-badge-warn";
    els.apiDetails.open = true;
  }
}

function readFormSettings() {
  return {
    apiKey: els.apiKey.value.trim(),
    baseUrl: els.baseUrl.value.trim(),
    model: els.model.value.trim(),
    providerPreset: els.providerPreset.value,
  };
}

async function loadApiForm() {
  const settings = await LazzySettings.get();
  els.providerPreset.value = settings.providerPreset;
  els.baseUrl.value = settings.baseUrl;
  els.model.value = settings.model;
  // Do not pre-fill password field; user pastes new key when changing
  els.apiKey.value = "";
  els.apiKey.placeholder = settings.apiKey
    ? `Saved (${LazzySettings.maskKey(settings.apiKey)}) — paste to replace`
    : "Paste your API key here";
  updateKeyBadge(settings);
}

async function saveApiFromForm() {
  const form = readFormSettings();
  if (!LazzySettings.hasValidKey(form.apiKey)) {
    const existing = await LazzySettings.get();
    if (!LazzySettings.hasValidKey(existing.apiKey)) {
      els.apiSaveStatus.textContent = "Enter a valid API key (at least 8 characters).";
      els.apiSaveStatus.className = "api-save-status error";
      els.apiDetails.open = true;
      return null;
    }
    // Keep existing key, update provider fields only
    const saved = await LazzySettings.save({ ...form, apiKey: existing.apiKey });
    els.apiSaveStatus.textContent = "Provider settings saved.";
    els.apiSaveStatus.className = "api-save-status ok";
    updateKeyBadge(saved);
    return saved;
  }

  const saved = await LazzySettings.save(form);
  els.apiKey.value = "";
  els.apiKey.placeholder = `Saved (${LazzySettings.maskKey(saved.apiKey)}) — paste to replace`;
  els.apiSaveStatus.textContent = "API key saved securely on this device.";
  els.apiSaveStatus.className = "api-save-status ok";
  updateKeyBadge(saved);
  logActivity("API key saved.");
  return saved;
}

/** Resolve settings for a run: form key overrides storage when pasted */
async function resolveSettingsForRun() {
  const form = readFormSettings();
  const stored = await LazzySettings.get();

  let merged;
  if (LazzySettings.hasValidKey(form.apiKey)) {
    merged = await LazzySettings.save(form);
  } else if (LazzySettings.hasValidKey(stored.apiKey)) {
    merged = await LazzySettings.save({ ...form, apiKey: stored.apiKey }, { keepExistingKey: true });
  } else {
    return null;
  }

  const { settings: aligned, adjusted, reason } = LazzySettings.alignWithApiKey(merged);
  if (adjusted) {
    const fixed = await LazzySettings.save(aligned);
    logActivity(reason);
    els.providerPreset.value = fixed.providerPreset;
    els.baseUrl.value = fixed.baseUrl;
    els.model.value = fixed.model;
    return fixed;
  }

  return merged;
}

function connectPort() {
  if (port) return;
  port = chrome.runtime.connect({ name: "popup" });
  port.onMessage.addListener(handleBackgroundMessage);
  port.onDisconnect.addListener(() => {
    port = null;
  });
}

function handleBackgroundMessage(msg) {
  if (!msg || !msg.type) return;

  switch (msg.type) {
    case "progress":
      if (msg.step != null) els.step.textContent = `${msg.step} / ${msg.maxSteps || 20}`;
      if (msg.thought) els.thought.textContent = msg.thought;
      if (msg.status) setStatus(msg.status, msg.statusKind || "running");
      if (msg.log) logActivity(msg.log);
      break;
    case "complete":
      setRunning(false);
      setStatus(msg.success ? "Complete" : "Stopped", msg.success ? "done" : "");
      if (msg.thought) els.thought.textContent = msg.thought;
      logActivity(msg.message || (msg.success ? "Task finished." : "Task stopped."));
      break;
    case "error":
      setRunning(false);
      setStatus("Error", "error");
      els.thought.textContent = msg.message || "Unknown error";
      logActivity(`Error: ${msg.message}`);
      break;
    default:
      break;
  }
}

async function runTask() {
  const task = els.prompt.value.trim();
  if (!task) {
    setStatus("Enter a task", "error");
    return;
  }

  const settings = await resolveSettingsForRun();
  if (!settings || !LazzySettings.hasValidKey(settings.apiKey)) {
    setStatus("Add your API key", "error");
    els.apiDetails.open = true;
    els.apiSaveStatus.textContent = "Paste your API key above, then Save or Run Task.";
    els.apiSaveStatus.className = "api-save-status error";
    return;
  }

  connectPort();
  setRunning(true);
  setStatus("Running…", "running");
  els.step.textContent = `0 / ${settings.maxSteps}`;
  els.thought.textContent = "Starting agent…";
  logActivity(`Task: ${task.slice(0, 80)}${task.length > 80 ? "…" : ""}`);

  port.postMessage({
    type: "startTask",
    task,
    settings: {
      apiKey: settings.apiKey,
      baseUrl: settings.baseUrl,
      model: settings.model,
      serverUrl: settings.serverUrl,
      maxSteps: settings.maxSteps,
      tavilyApiKey: settings.tavilyApiKey || "",
    },
  });
}

function stopTask() {
  if (port) {
    port.postMessage({ type: "stopTask" });
  }
  chrome.runtime.sendMessage({ type: "stopTask" }).catch(() => {});
  setRunning(false);
  setStatus("Stopping…", "");
}

els.apiKey.addEventListener("input", () => {
  const detected = LazzySettings.detectProviderFromKey(els.apiKey.value);
  if (!detected) return;
  els.providerPreset.value = detected;
  const applied = LazzySettings.applyPreset(detected);
  els.baseUrl.value = applied.baseUrl;
  els.model.value = applied.model;
});

els.providerPreset.addEventListener("change", () => {
  const applied = LazzySettings.applyPreset(els.providerPreset.value, readFormSettings());
  if (applied.baseUrl) els.baseUrl.value = applied.baseUrl;
  if (applied.model) els.model.value = applied.model;
});

els.saveApiBtn.addEventListener("click", saveApiFromForm);

els.toggleKey.addEventListener("click", () => {
  const isPassword = els.apiKey.type === "password";
  els.apiKey.type = isPassword ? "text" : "password";
});

els.runBtn.addEventListener("click", runTask);
els.stopBtn.addEventListener("click", stopTask);

async function updateTabWarning() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url || LazzyTabs.isAutomatableUrl(tab.url)) {
      els.tabWarning.classList.add("hidden");
      return;
    }
    els.tabWarning.classList.remove("hidden");
    els.tabWarning.textContent =
      `You're on ${LazzyTabs.describeUrl(tab.url)}. Chrome blocks automation there — ` +
      `Run Task will open google.com in this tab first (or include a URL in your prompt).`;
  } catch {
    els.tabWarning.classList.add("hidden");
  }
}

loadApiForm();
updateTabWarning();

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.apiKey) {
    loadApiForm();
  }
});

chrome.storage.session?.get?.(["agentRunning", "lastThought", "lastStep"])?.then((data) => {
  if (data?.agentRunning) {
    connectPort();
    setRunning(true);
    setStatus("Running…", "running");
    if (data.lastStep) els.step.textContent = data.lastStep;
    if (data.lastThought) els.thought.textContent = data.lastThought;
  }
});

// Progress when popup was closed and reopened (no active port)
chrome.runtime.onMessage.addListener((msg) => {
  if (port) return;
  if (msg.type === "progress" || msg.type === "complete" || msg.type === "error") {
    handleBackgroundMessage(msg);
  }
});
