import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { slackAdapter } from "./adapters/slack.js";
import { discordAdapter } from "./adapters/discord.js";
import { webhookAdapter } from "./adapters/webhook.js";
import type { TaskwareEvent } from "./types.js";

const SAMPLE_EVENT: TaskwareEvent = {
  id: "evt-1",
  type: "batch.failed",
  occurredAt: "2026-12-28T12:00:00.000Z",
  workflow: { id: "wf-1", slug: "demo-enrichment", name: "Demo Item Enrichment" },
  batch: {
    id: "batch-1",
    name: "Nightly Batch",
    status: "FAILED",
    total: 4,
    completed: 3,
    failed: 1,
    avgDurationMs: 1200,
    dashboardUrl: "http://127.0.0.1:3000/batches/batch-1",
  },
  failures: [{ taskId: "task-12345678", stepKey: "enrich", error: "422 Unprocessable Entity" }],
};

describe("integrations/adapters", () => {
  it("slack adapter builds Block Kit JSON and validates hooks.slack.com URL", async () => {
    await assert.rejects(
      () => slackAdapter.validateDestination({ webhookUrl: "https://example.com/hook" }),
      /hooks\.slack\.com/
    );

    const req = slackAdapter.buildRequest(
      { webhookUrl: "https://hooks.slack.com/services/T00/B00/XXX", channelLabel: "#ops" },
      SAMPLE_EVENT,
      "del-1"
    );
    const body = JSON.parse(req.body);
    assert.ok(Array.isArray(body.blocks));
    assert.ok(req.body.includes("Open in Taskware"));
    assert.ok(req.body.includes("batches/batch-1"));
  });

  it("discord adapter builds color-coded Embed JSON and validates Discord URL", async () => {
    await assert.rejects(
      () => discordAdapter.validateDestination({ webhookUrl: "https://example.com/hook" }),
      /discord\.com/
    );

    const req = discordAdapter.buildRequest(
      { webhookUrl: "https://discord.com/api/webhooks/123/abc" },
      SAMPLE_EVENT,
      "del-2"
    );
    const body = JSON.parse(req.body);
    assert.equal(body.embeds[0].color, 0xef4444);
    assert.equal(body.embeds[0].url, "http://127.0.0.1:3000/batches/batch-1");
  });

  it("webhook adapter signs payload with HMAC-SHA256", () => {
    const secret = "whsec_unit_test";
    const req = webhookAdapter.buildRequest(
      { url: "https://example.com/sink", signingSecret: secret },
      SAMPLE_EVENT,
      "del-3"
    );
    assert.equal(req.headers["X-Taskware-Event"], "batch.failed");
    assert.equal(req.headers["X-Taskware-Delivery"], "del-3");
    const ts = req.headers["X-Taskware-Timestamp"];
    const expected =
      "sha256=" +
      crypto.createHmac("sha256", secret).update(`${ts}.${req.body}`).digest("hex");
    assert.equal(req.headers["X-Taskware-Signature-256"], expected);
  });
});
