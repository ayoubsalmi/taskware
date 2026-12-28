#!/usr/bin/env node
/**
 * Paced live MCP demo runner for recording Taskware screencasts.
 * Usage:
 *   TASKWARE_API_KEY=tw_live_... node scripts/demo-video.mjs
 */

const MCP_URL = process.env.TASKWARE_MCP_URL || "http://127.0.0.1:3002/mcp";
const WEB_URL = process.env.TASKWARE_APP_URL || "http://127.0.0.1:3000";
const API_KEY = process.env.TASKWARE_API_KEY || "tw_live_local_dev_key_taskware";

const headers = {
  "Content-Type": "application/json",
  Accept: "application/json, text/event-stream",
  Authorization: `Bearer ${API_KEY}`,
};

async function callTool(name, args = {}) {
  const res = await fetch(MCP_URL, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method: "tools/call", params: { name, arguments: args } }),
  });
  const text = await res.text();
  const dataLine = text.split("\n").find((l) => l.startsWith("data: "));
  const rpc = JSON.parse(dataLine ? dataLine.slice(6) : text);
  if (rpc.error) throw new Error(`MCP error (${name}): ${JSON.stringify(rpc.error)}`);
  if (rpc.result?.isError) throw new Error(`Tool ${name} failed: ${rpc.result.content[0]?.text}`);
  return JSON.parse(rpc.result.content[0].text);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  console.log("=== Taskware Live MCP Demo ===");
  console.log(`Web UI: ${WEB_URL}`);
  console.log(`MCP:    ${MCP_URL}\n`);

  // 1. Self-healing HTTP Batch
  console.log("[1/2] Launching demo-enrichment Batch (alpha, beta-flaky, gamma-fail, delta)...");
  const batch = await callTool("run_batch", {
    workflow: "demo-enrichment",
    name: "Demo: Self-Healing Batch",
    concurrency: 2,
    inputs: [
      { item: "alpha" },
      { item: "beta-flaky" },
      { item: "gamma-fail" },
      { item: "delta" },
    ],
  });
  console.log(`  -> Open Batch UI: ${batch.dashboardUrl}`);

  let status;
  for (let i = 0; i < 30; i++) {
    status = await callTool("get_batch_status", { batchId: batch.batchId, includeFailedDetails: true });
    if (status.status === "FAILED") break;
    await sleep(1000);
  }
  console.log(`  -> Paused at ${status.completed}/${status.total} (failed: ${status.failed})`);

  const failed = status.failedItems?.[0];
  if (failed) {
    console.log(`  -> Failed Task UI: ${WEB_URL}/tasks/${failed.taskId}`);
    console.log("  -> Pausing 4s before surgical MCP retry_step({ forcePass: true })...");
    await sleep(4000);
    await callTool("retry_step", {
      stepRunId: failed.failedStepRunId,
      inputOverride: { forcePass: true },
    });
    for (let i = 0; i < 20; i++) {
      status = await callTool("get_batch_status", { batchId: batch.batchId });
      if (status.status === "COMPLETED") break;
      await sleep(1000);
    }
    console.log(`  -> Healed! Final status: ${status.status} ${status.completed}/${status.total}\n`);
  }

  // 2. Hybrid HTTP + Agent Pull Batch
  console.log("[2/2] Launching hybrid-agent-enrichment Batch...");
  const hybrid = await callTool("run_batch", {
    workflow: "hybrid-agent-enrichment",
    name: "Demo: Hybrid Agent Pull",
    concurrency: 2,
    inputs: [{ item: "taskware-core" }, { item: "openclaw-bridge" }],
  });
  console.log(`  -> Open Hybrid Batch UI: ${hybrid.dashboardUrl}`);

  let completed = 0;
  for (let i = 0; i < 30 && completed < 2; i++) {
    const claim = await callTool("claim_next_step", {
      batchId: hybrid.batchId,
      workerId: "demo-agent",
      leaseSeconds: 120,
    });
    if (!claim.claimed) {
      await sleep(1000);
      continue;
    }
    console.log(`  -> Claimed WAITING_AGENT step for "${claim.step.stepInput?.item}" — pausing 3s...`);
    await sleep(3000);
    await callTool("complete_step", {
      stepRunId: claim.step.stepRunId,
      output: {
        summary: `Enriched ${claim.step.stepInput?.item} locally via MCP agent`,
        score: 94,
      },
      logs: ["Completed by scripts/demo-video.mjs"],
    });
    completed++;
  }

  for (let i = 0; i < 20; i++) {
    const hs = await callTool("get_batch_status", { batchId: hybrid.batchId });
    if (hs.status === "COMPLETED") {
      console.log(`  -> Hybrid Batch Final: ${hs.status} ${hs.completed}/${hs.total}`);
      break;
    }
    await sleep(1000);
  }

  console.log("\n=== Demo Complete ===");
}

main().catch((err) => {
  console.error("Demo failed:", err);
  process.exit(1);
});
