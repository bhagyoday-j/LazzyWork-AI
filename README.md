# LazzyWork AI

Production-ready **agentic browser automation** for Chrome. Enter a natural-language task; the AI plans steps, executes DOM actions, observes results, and repeats until done.

LazzyWork AI: prompt → plan → act → observe → loop.

## Architecture

```
User (side panel) → background.js → Node server → LLM (OpenAI-compatible)
                       ↓                              ↑
                 content.js ← execute JSON action ← JSON step
```

| Layer | Role |
|--------|------|
| **side panel** | Task input, status, AI thought, activity log |
| **background** | Agent loop (max 20 steps), tab messaging, backend calls |
| **content** | `click`, `type`, `extract`, `navigate`, `wait`, highlight |
| **server** | `planner` (LLM), `memory` (history), `executor` (Tavily search) |

## Requirements

- **Node.js** 18+ (for native `fetch`)
- **Google Chrome** (Manifest V3)
- An **API key** for any OpenAI-compatible endpoint (OpenAI, OpenRouter, xAI Grok, Groq, Gemini, etc.)
- (Optional) **Tavily API Key** for real-time web search capabilities

## Quick start

### 1. Install and start the backend

```bash
cd "Agentic Chrome"
npm run icons    # optional: create placeholder extension icons
npm start
```

Server runs at **http://localhost:3847** (override with `PORT=4000 npm start`). Native Node.js HTTP server (no external dependencies for routing).

Verify:

```bash
curl http://localhost:3847/health
```

### 2. Load the extension

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. **Load unpacked** → select the `extension/` folder
4. Pin **LazzyWork AI** to the toolbar
5. Click the icon — UI opens in the **side panel** (right edge of Chrome) so you can watch the page while the agent runs

### 3. Configure API settings

1. Click the extension icon → **⚙** (or right-click → Options)
2. Set:
   - **API Key** — your provider key
   - **Base URL** — provider chat completions base (see below)
   - **Model** — e.g. `gpt-4o-mini`, `openai/gpt-4o-mini` (OpenRouter)
   - **Backend URL** — `http://localhost:3847` (default)
   - **Tavily API Key** — (Optional) for search action support

Settings are stored in **`chrome.storage.local`** on your machine only.

### 4. Run a task

1. Open a normal web page (not `chrome://` URLs)
2. Click the LazzyWork icon to open the **side panel**
3. Describe the task, click **Run Task** — the website stays on the left; status and thoughts stay in the panel
4. Watch **Status**, **Step**, **Page**, **AI Thought**, and **Activity** while clicks/highlights happen on the page

Example prompts:

- `Go to google.com and search for "weather in London"`
- `Click the first link that contains "Documentation"`
- `Extract the main heading text from this page`
- `Search for the latest news about SpaceX using Tavily`

## Provider examples

| Provider | Base URL | Model example |
|----------|----------|----------------|
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` |
| OpenRouter | `https://openrouter.ai/api/v1` | `openai/gpt-4o-mini` |
| xAI (Grok) | `https://api.x.ai/v1` | `grok-2-latest` |
| Groq | `https://api.groq.com/openai/v1` | `llama-3.3-70b-versatile` |
| Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-2.0-flash` |
| LM Studio | `http://localhost:1234/v1` | your loaded model id |
| Tavily | (Set in its own field) | N/A (Search API) |

OpenRouter may require extra headers in some setups; if requests fail, check their dashboard for model id and billing.

## LLM response format (strict JSON)

Each step must look like:

```json
{
  "thought": "I need to focus the search box first.",
  "action": "click",
  "selector": "textarea[name='q']",
  "value": "",
  "url": "",
  "done": false
}
```

**Actions:** `click` | `type` | `navigate` | `extract` | `wait` | `search`

Set `"done": true` when the task is finished.

## Manual Interaction

If the agent is stuck or needs you to solve a CAPTCHA/login:
1. The agent may highlight an element in **orange** and ask for manual help.
2. Perform the action yourself in the browser tab.
3. Click **"I've done it"** in the side panel to let the agent continue.

## API endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/health` | Server health check |
| POST | `/agent/step` | Next action (body: task, history, pageContext, llm) |
| POST | `/agent/reset` | Clear server session memory |

## Safety

- **Max 20 steps** per task (configurable 1–50 in options)
- **Retry** up to 2 times per failed DOM action
- Invalid selectors return errors to the model on the next step
- API keys are sent only to **your local server**, then to **your** LLM endpoint

Do not expose the Node server to the public internet without authentication.

## Project structure

```
├── extension/
│   ├── manifest.json
│   ├── popup.html / popup.js / popup.css
│   ├── background.js      # agent loop
│   ├── content.js         # DOM automation
│   ├── options.html / options.js
│   └── icons/
├── server/
│   ├── index.js
│   └── agent/
│       ├── planner.js
│       ├── executor.js
│       ├── memory.js
│       └── prompts.js
├── package.json
└── README.md
```

## Debugging

- **Extension service worker:** `chrome://extensions` → LazzyWork AI → **Service worker** → Inspect
- **Content script:** DevTools on the target page → Console → `[LazzyWork]` logs
- **Server:** terminal running `npm start`

Common issues:

| Problem | Fix |
|---------|-----|
| Backend error | Run `npm start`; check Backend URL in options |
| Could not read page | Refresh tab; avoid `chrome://` pages |
| API key missing | Save key in extension options |
| LLM parse error | Use a model that follows JSON instructions |

## Development

```bash
npm run dev   # node --watch server/index.js
```

## Future ideas (not implemented)

- Playwright fallback for heavy automation
- Screenshot + vision models for visual grounding
- Persistent memory across sessions in `chrome.storage`

## License

MIT
