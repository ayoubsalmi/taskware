import path from "node:path";
import { fileURLToPath } from "node:url";
import { and, eq } from "drizzle-orm";
import { getDb, closeDb } from "./client.js";
import { apiKeys, workflows, workflowSteps } from "./schema.js";
import { runMigrations } from "./migrate.js";
import { hashApiKey, generateApiKey } from "../crypto/auth.js";
import { ensureInitialAdminUser } from "../services/users.js";

export async function seedDatabase(): Promise<{
  workflowSlug: string;
  apiKeyCreated: string | null;
}> {
  await runMigrations();
  await ensureInitialAdminUser();
  const db = getDb();
  const demoBaseUrl = (process.env.DEMO_API_URL || "http://127.0.0.1:4001").replace(/\/$/, "");

  // 1. Seed Demo Workflow idempotently
  const slug = "demo-enrichment";
  const [existing] = await db.select().from(workflows).where(eq(workflows.slug, slug)).limit(1);

  const DEMO_OUTPUT_SCHEMAS: Record<string, Record<string, unknown>> = {
    fetch: {
      type: "object",
      required: ["url", "tags"],
      properties: {
        item: { type: "string" },
        url: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
      },
    },
    enrich: {
      type: "object",
      required: ["summary", "score"],
      properties: {
        summary: { type: "string" },
        score: { type: "number" },
      },
    },
    finalize: {
      type: "object",
      required: ["status", "finalScore"],
      properties: {
        status: { type: "string" },
        finalScore: { type: "number" },
      },
    },
  };

  if (existing) {
    // Backfill outputSchema on existing demo steps when empty
    for (const [stepKey, schema] of Object.entries(DEMO_OUTPUT_SCHEMAS)) {
      const [row] = await db
        .select({ id: workflowSteps.id, outputSchema: workflowSteps.outputSchema })
        .from(workflowSteps)
        .where(and(eq(workflowSteps.workflowId, existing.id), eq(workflowSteps.stepKey, stepKey)))
        .limit(1);
      if (row && (!row.outputSchema || Object.keys(row.outputSchema).length === 0)) {
        await db
          .update(workflowSteps)
          .set({ outputSchema: schema })
          .where(eq(workflowSteps.id, row.id));
      }
    }
  } else {
    const [wf] = await db
      .insert(workflows)
      .values({
        slug,
        name: "Demo Item Enrichment",
        description:
          "3-step HTTP pipeline calling the bundled demo API. Supports flaky retry ('beta-flaky') and resumable 422 failure ('gamma-fail').",
        inputSchema: {
          type: "object",
          required: ["item"],
          properties: {
            item: { type: "string", description: "Item name to enrich" },
            forcePass: { type: "boolean", description: "Bypass demo 422 validation on step 2" },
          },
        },
        isActive: true,
      })
      .returning();

    await db.insert(workflowSteps).values([
      {
        workflowId: wf.id,
        stepKey: "fetch",
        name: "Fetch Item Metadata",
        orderIndex: 1,
        method: "POST",
        urlTemplate: `${demoBaseUrl}/step1/fetch`,
        headersTemplate: { "Content-Type": "application/json" },
        mappingMode: "passthrough",
        timeoutSeconds: 30,
        maxRetries: 2,
        retryBackoffSec: 2,
        outputSchema: {
          type: "object",
          required: ["url", "tags"],
          properties: {
            item: { type: "string" },
            url: { type: "string" },
            tags: { type: "array", items: { type: "string" } },
          },
        },
        isActive: true,
        iconType: "http",
      },
      {
        workflowId: wf.id,
        stepKey: "enrich",
        name: "Enrich Item",
        orderIndex: 2,
        method: "POST",
        urlTemplate: `${demoBaseUrl}/step2/enrich`,
        headersTemplate: { "Content-Type": "application/json" },
        mappingMode: "template",
        bodyTemplate: {
          item: "{{input.item}}",
          sourceUrl: "{{steps.fetch.output.url}}",
          tags: "{{steps.fetch.output.tags}}",
          forcePass: "{{input.forcePass ?? false}}",
        },
        timeoutSeconds: 30,
        maxRetries: 2,
        retryBackoffSec: 2,
        outputSchema: {
          type: "object",
          required: ["summary", "score"],
          properties: {
            summary: { type: "string" },
            score: { type: "number" },
          },
        },
        isActive: true,
        iconType: "ai",
      },
      {
        workflowId: wf.id,
        stepKey: "finalize",
        name: "Finalize & Save",
        orderIndex: 3,
        method: "POST",
        urlTemplate: `${demoBaseUrl}/step3/finalize`,
        headersTemplate: { "Content-Type": "application/json" },
        mappingMode: "template",
        bodyTemplate: {
          item: "{{input.item}}",
          summary: "{{prev.summary}}",
          score: "{{prev.score}}",
        },
        timeoutSeconds: 30,
        maxRetries: 2,
        retryBackoffSec: 2,
        outputSchema: {
          type: "object",
          required: ["status", "finalScore"],
          properties: {
            status: { type: "string" },
            finalScore: { type: "number" },
          },
        },
        isActive: true,
        iconType: "save",
      },
    ]);
  }

  // 1b. Seed Hybrid HTTP + Agent Pull Workflow idempotently
  const hybridSlug = "hybrid-agent-enrichment";
  const [existingHybrid] = await db
    .select({ id: workflows.id })
    .from(workflows)
    .where(eq(workflows.slug, hybridSlug))
    .limit(1);

  if (!existingHybrid) {
    const [hwf] = await db
      .insert(workflows)
      .values({
        slug: hybridSlug,
        name: "Hybrid HTTP + Agent Enrichment",
        description:
          "Hybrid pipeline: Step 1 fetches metadata via HTTP, Step 2 pauses in WAITING_AGENT for an AI agent (OpenClaw / OpenCode / local worker) to run code and submit { summary, score }, Step 3 finalizes via HTTP.",
        inputSchema: {
          type: "object",
          required: ["item"],
          properties: {
            item: { type: "string", description: "Item name to enrich" },
          },
        },
        isActive: true,
      })
      .returning();

    await db.insert(workflowSteps).values([
      {
        workflowId: hwf.id,
        stepKey: "fetch",
        name: "Fetch Item Metadata",
        orderIndex: 1,
        executorType: "http",
        instructions: "",
        method: "POST",
        urlTemplate: `${demoBaseUrl}/step1/fetch`,
        headersTemplate: { "Content-Type": "application/json" },
        mappingMode: "passthrough",
        timeoutSeconds: 30,
        maxRetries: 2,
        retryBackoffSec: 2,
        outputSchema: {
          type: "object",
          required: ["url", "tags"],
          properties: {
            item: { type: "string" },
            url: { type: "string" },
            tags: { type: "array", items: { type: "string" } },
          },
        },
        isActive: true,
        iconType: "http",
      },
      {
        workflowId: hwf.id,
        stepKey: "agent_enrich",
        name: "Agent Enrich (Pull Step)",
        orderIndex: 2,
        executorType: "agent",
        instructions:
          "Analyze the fetched metadata (item, url, tags) locally on the agent side and return a JSON object containing { summary: string, score: number (0-100) }.",
        method: "POST",
        urlTemplate: "",
        headersTemplate: {},
        mappingMode: "template",
        bodyTemplate: {
          item: "{{input.item}}",
          sourceUrl: "{{steps.fetch.output.url}}",
          tags: "{{steps.fetch.output.tags}}",
        },
        timeoutSeconds: 300,
        maxRetries: 2,
        retryBackoffSec: 10,
        outputSchema: {
          type: "object",
          required: ["summary", "score"],
          properties: {
            summary: { type: "string" },
            score: { type: "number" },
          },
        },
        isActive: true,
        iconType: "ai",
      },
      {
        workflowId: hwf.id,
        stepKey: "finalize",
        name: "Finalize & Save",
        orderIndex: 3,
        executorType: "http",
        instructions: "",
        method: "POST",
        urlTemplate: `${demoBaseUrl}/step3/finalize`,
        headersTemplate: { "Content-Type": "application/json" },
        mappingMode: "template",
        bodyTemplate: {
          item: "{{input.item}}",
          summary: "{{prev.summary}}",
          score: "{{prev.score}}",
        },
        timeoutSeconds: 30,
        maxRetries: 2,
        retryBackoffSec: 2,
        outputSchema: {
          type: "object",
          required: ["status", "finalScore"],
          properties: {
            status: { type: "string" },
            finalScore: { type: "number" },
          },
        },
        isActive: true,
        iconType: "save",
      },
    ]);
  }

  // 2. Seed initial API key if none exist
  let apiKeyCreated: string | null = null;
  const existingKeys = await db.select({ id: apiKeys.id }).from(apiKeys).limit(1);
  if (existingKeys.length === 0) {
    const seedKey = process.env.TASKWARE_SEED_API_KEY?.trim();
    if (seedKey) {
      await db.insert(apiKeys).values({
        name: "Default Seed Key",
        keyPrefix: seedKey.slice(0, 12),
        keyHash: hashApiKey(seedKey),
        scopes: ["run", "mcp", "admin"],
      });
      apiKeyCreated = seedKey;
    } else {
      const generated = generateApiKey();
      await db.insert(apiKeys).values({
        name: "Default Dev Key",
        keyPrefix: generated.prefix,
        keyHash: generated.hash,
        scopes: ["run", "mcp", "admin"],
      });
      apiKeyCreated = generated.rawKey;
    }
  }

  return { workflowSlug: slug, apiKeyCreated };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  seedDatabase()
    .then(async (result) => {
      console.log(`Seeded workflow: ${result.workflowSlug}`);
      if (result.apiKeyCreated) {
        console.log(`Generated initial API key (save it now): ${result.apiKeyCreated}`);
      }
      await closeDb();
    })
    .catch(async (err) => {
      console.error("Seed failed:", err);
      await closeDb();
      process.exit(1);
    });
}
