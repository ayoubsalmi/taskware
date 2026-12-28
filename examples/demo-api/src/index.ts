import http from "node:http";

const PORT = Number(process.env.DEMO_API_PORT || 4001);
const flakySeen = new Map<string, number>();
const webhookSinkEvents: Array<{
  receivedAt: string;
  headers: Record<string, string | string[] | undefined>;
  rawBody: string;
  body: unknown;
}> = [];

function readRaw(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

function readJson(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text) as Record<string, unknown>);
      } catch {
        resolve({ raw: text });
      }
    });
  });
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
  const url = req.url || "/";

  if (req.method === "GET" && url === "/health") {
    return sendJson(res, 200, { ok: true, service: "taskware-demo-api" });
  }

  if (req.method === "POST" && url === "/step1/fetch") {
    const body = await readJson(req);
    const item = String(body.item ?? "unknown");
    const slug = item.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return sendJson(res, 200, {
      item,
      url: `https://example.com/items/${slug}`,
      tags: ["demo", "v1", slug],
      fetchedAt: new Date().toISOString(),
    });
  }

  if (req.method === "POST" && url === "/step2/enrich") {
    const body = await readJson(req);
    const item = String(body.item ?? "unknown");
    const forcePass = body.forcePass === true || body.forcePass === "true";

    // Simulate transient 503 failure on first attempt for "flaky" items
    if (item.toLowerCase().includes("flaky")) {
      const count = (flakySeen.get(item) ?? 0) + 1;
      flakySeen.set(item, count);
      if (count === 1) {
        return sendJson(res, 503, {
          error: "Temporary upstream rate limit (simulated flaky failure #1)",
        });
      }
    }

    // Simulate fatal 422 validation error until user/agent passes forcePass: true
    if (item.toLowerCase().includes("fail") && !forcePass) {
      return sendJson(res, 422, {
        error: "Needs forcePass=true to enrich restricted item",
        item,
      });
    }

    return sendJson(res, 200, {
      item,
      summary: `Enriched ${item}`,
      score: forcePass ? 88 : 92,
      sourceUrl: body.sourceUrl ?? null,
      tags: body.tags ?? [],
    });
  }

  if (req.method === "POST" && url === "/step3/finalize") {
    const body = await readJson(req);
    return sendJson(res, 200, {
      status: "saved",
      item: body.item ?? "unknown",
      summary: body.summary ?? "",
      finalScore: body.score ?? 0,
      completedAt: new Date().toISOString(),
    });
  }

  if (req.method === "POST" && url === "/webhook-sink") {
    const rawBody = await readRaw(req);
    let body: unknown = rawBody;
    try {
      body = JSON.parse(rawBody);
    } catch {
      // Keep raw string
    }
    webhookSinkEvents.unshift({
      receivedAt: new Date().toISOString(),
      headers: req.headers,
      rawBody,
      body,
    });
    if (webhookSinkEvents.length > 20) webhookSinkEvents.length = 20;
    return sendJson(res, 200, { ok: true, count: webhookSinkEvents.length });
  }

  if (req.method === "GET" && url === "/webhook-sink/events") {
    return sendJson(res, 200, { events: webhookSinkEvents });
  }

  if (req.method === "DELETE" && url === "/webhook-sink/events") {
    webhookSinkEvents.length = 0;
    return sendJson(res, 200, { ok: true, count: 0 });
  }

  return sendJson(res, 404, { error: `Unknown route: ${req.method} ${url}` });
});

server.listen(PORT, () => {
  console.log(`[demo-api] Listening on http://127.0.0.1:${PORT}`);
});
