import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  closeDb,
  createIntegration,
  deleteIntegration,
  deleteWorkflow,
  emitLifecycleEvent,
  ensureInitialAdminUser,
  importWorkflowFromYaml,
  listIntegrationDeliveries,
  runMigrations,
  stopBoss,
  validateWorkflowDag,
} from "../packages/core/dist/index.js";

async function main() {
  console.log("[integration] Running migrations...");
  await runMigrations();

  console.log("[integration] Verifying admin user bootstrap...");
  const admin = await ensureInitialAdminUser();
  assert.ok(admin.id);

  console.log("[integration] Verifying DAG cycle rejection...");
  assert.throws(() =>
    validateWorkflowDag([
      { stepKey: "a", dependsOn: ["b"] },
      { stepKey: "b", dependsOn: ["a"] },
    ])
  );

  console.log("[integration] Verifying YAML import...");
  const yamlPath = path.resolve("examples/workflows/parallel-dag-demo.yaml");
  const yaml = fs.readFileSync(yamlPath, "utf8");
  const wf = await importWorkflowFromYaml(yaml, { upsert: true });
  assert.equal(wf.slug, "parallel-dag-demo");
  assert.equal(wf.steps.length, 5);
  assert.deepEqual(wf.steps[0].dependsOn, []);
  assert.deepEqual(wf.steps[1].dependsOn, []);
  assert.deepEqual(wf.steps[2].dependsOn, ["fetch_primary", "fetch_secondary"]);

  console.log("[integration] Verifying atomic batch.waiting_agent dedup constraint...");
  const integ = await createIntegration({
    name: "CI Dedup Test",
    type: "webhook",
    config: { url: "https://example.com/ci-hook", signingSecret: "whsec_ci" },
    defaultEvents: ["batch.waiting_agent"],
    isActive: true,
  });
  try {
    const fakeEvent = {
      id: "00000000-0000-0000-0000-000000000099",
      type: "batch.waiting_agent",
      occurredAt: new Date().toISOString(),
      workflow: { id: wf.id, slug: wf.slug, name: wf.name },
      batch: {
        id: "00000000-0000-0000-0000-000000000077",
        name: "Dedup Batch",
        status: "RUNNING",
        total: 2,
        completed: 0,
        failed: 0,
        avgDurationMs: null,
        dashboardUrl: "http://127.0.0.1:3000",
      },
    };
    const bindings = [{ integrationId: integ.id, events: ["batch.waiting_agent"] }];
    const [r1, r2] = await Promise.all([
      emitLifecycleEvent(fakeEvent, bindings, {
        entityType: "batch",
        entityId: "00000000-0000-0000-0000-000000000077",
        dedupeOncePerEntity: true,
      }),
      emitLifecycleEvent(fakeEvent, bindings, {
        entityType: "batch",
        entityId: "00000000-0000-0000-0000-000000000077",
        dedupeOncePerEntity: true,
      }),
    ]);
    assert.equal(r1 + r2, 1, `Expected exactly 1 enqueued delivery, got ${r1 + r2}`);
    const deliveries = await listIntegrationDeliveries({ integrationId: integ.id });
    assert.equal(deliveries.length, 1);
  } finally {
    await deleteIntegration(integ.id);
    await deleteWorkflow(wf.id);
  }

  console.log("[integration] All Postgres integration tests PASSED!");
  await stopBoss();
  await closeDb();
}

main().catch(async (err) => {
  console.error("[integration] FAILED:", err);
  await stopBoss();
  await closeDb();
  process.exit(1);
});
