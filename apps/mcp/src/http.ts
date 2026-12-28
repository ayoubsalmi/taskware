import http from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { verifyApiKey } from "@taskware/core";
import { createTaskwareMcpServer } from "./server.js";

const PORT = Number(process.env.MCP_PORT || 3002);
const HOST = process.env.MCP_HOST || "127.0.0.1";
const MAX_BODY_BYTES = 2 * 1024 * 1024;

function extractBearerToken(req: http.IncomingMessage): string | null {
  const xApiKey = req.headers["x-api-key"];
  if (typeof xApiKey === "string" && xApiKey.trim()) return xApiKey.trim();
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return null;
}

function isOriginAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1" || parsed.hostname === "::1") {
      return true;
    }
    const allowed = new Set<string>();
    if (process.env.TASKWARE_APP_URL) {
      allowed.add(new URL(process.env.TASKWARE_APP_URL).origin);
    }
    for (const raw of (process.env.MCP_ALLOWED_ORIGINS || "").split(",")) {
      const trimmed = raw.trim();
      if (trimmed) allowed.add(new URL(trimmed).origin);
    }
    return allowed.has(parsed.origin);
  } catch {
    return false;
  }
}

const server = http.createServer(async (req, res) => {
  const url = (req.url || "/").split("?")[0];

  if (req.method === "GET" && url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, service: "taskware-mcp" }));
    return;
  }

  if (url !== "/mcp") {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not Found" }));
    return;
  }

  if (!isOriginAllowed(req.headers.origin)) {
    res.writeHead(403, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Forbidden: disallowed Origin header." }));
    return;
  }

  const contentLength = Number(req.headers["content-length"] || "0");
  if (contentLength > MAX_BODY_BYTES) {
    res.writeHead(413, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Payload Too Large." }));
    return;
  }

  // Authenticate unless AUTH_DISABLED=true
  if (process.env.AUTH_DISABLED !== "true") {
    const token = extractBearerToken(req);
    const verified = await verifyApiKey(token);
    if (!verified) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Unauthorized: valid Bearer API key required." }));
      return;
    }
    const scopes = verified.scopes ?? [];
    if (!scopes.includes("mcp") && !scopes.includes("admin")) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: 'Forbidden: API key lacks "mcp" scope.' }));
      return;
    }
  }

  if (req.method === "POST") {
    try {
      const mcpServer = createTaskwareMcpServer();
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });
      res.on("close", () => {
        void transport.close();
        void mcpServer.close();
      });
      await mcpServer.connect(transport);
      await transport.handleRequest(req, res);
    } catch (err) {
      console.error("[taskware-mcp] HTTP request error:", err);
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Internal MCP Server Error" }));
      }
    }
    return;
  }

  res.writeHead(405, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: "Method Not Allowed (use POST /mcp)" }));
});

server.listen(PORT, HOST, () => {
  console.log(`[taskware-mcp] Streamable HTTP listening on http://${HOST}:${PORT}/mcp`);
});
