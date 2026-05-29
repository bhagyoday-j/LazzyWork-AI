/**
 * LazzyWork AI — Express backend (agent brain)
 */

const http = require("http");
const { planNextStep } = require("./agent/planner");
const { formatStepResponse, handleSearch } = require("./agent/executor");
const { SessionMemory } = require("./agent/memory");

const PORT = Number(process.env.PORT) || 3847;
const sessions = new Map();

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    sendJson(res, 204, {});
    return;
  }

  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

  try {
    if (req.method === "GET" && url.pathname === "/health") {
      sendJson(res, 200, { ok: true, service: "lazzywork-ai", version: "1.0.0" });
      return;
    }

    if (req.method === "POST" && url.pathname === "/agent/step") {
      const body = await readBody(req);
      const sessionKey = body.sessionId || body.task || "default";
      let memory = sessions.get(sessionKey);
      if (!memory) {
        memory = new SessionMemory();
        sessions.set(sessionKey, memory);
      }

      if (Array.isArray(body.history)) {
        memory.replaceHistory(body.history);
      }

      const step = await planNextStep({
        task: body.task,
        step: body.step,
        maxSteps: body.maxSteps || 20,
        pageContext: body.pageContext || {},
        memory,
        llm: body.llm || {},
      });

      memory.recordStep(body.step, step.raw, step.parsed);

      let response = formatStepResponse(step.parsed);
      
      // Handle search action server-side
      if (step.parsed.action === "search") {
        try {
          const searchResult = await handleSearch(step.parsed.value, body.tavilyApiKey);
          response.searchResult = searchResult;
        } catch (searchErr) {
          console.error("[LazzyWork Server] Search error:", searchErr.message);
          response.searchError = searchErr.message;
        }
      }

      sendJson(res, 200, response);
      return;
    }

    if (req.method === "POST" && url.pathname === "/agent/reset") {
      const body = await readBody(req);
      const sessionKey = body.sessionId || body.task || "default";
      sessions.delete(sessionKey);
      sendJson(res, 200, { ok: true });
      return;
    }

    sendJson(res, 404, { error: "Not found" });
  } catch (err) {
    console.error("[LazzyWork Server]", err);
    sendJson(res, 500, { error: err.message || "Internal server error" });
  }
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(
      `\nPort ${PORT} is already in use — another LazzyWork server may still be running.\n` +
        `  • Use it as-is: http://localhost:${PORT}/health\n` +
        `  • Or stop it:  Get-NetTCPConnection -LocalPort ${PORT} | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }\n` +
        `  • Or use another port:  $env:PORT=3848; npm start\n`
    );
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, () => {
  console.log(`LazzyWork AI server listening on http://localhost:${PORT}`);
  console.log(`Health: http://localhost:${PORT}/health`);
});
