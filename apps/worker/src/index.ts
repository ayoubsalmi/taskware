import {
  closeDb,
  deliverIntegrationJob,
  dispatchBatchSlots,
  getBoss,
  pruneOldCompletedPayloads,
  QUEUE_NAMES,
  reclaimExpiredAgentLeases,
  rollupBatchStatus,
  runMigrations,
  stopBoss,
  syncAllActiveSchedules,
  triggerScheduleNow,
  type BatchDispatchJob,
  type IntegrationDeliverJob,
  type PrunePayloadsJob,
  type ScheduleTriggerJob,
  type StepExecuteJob,
} from "@taskware/core";
import { startCancelBus, stopCancelBus } from "./cancel-bus.js";
import { handleExecuteStep } from "./handlers/execute-step.js";

async function main() {
  console.log("[worker] Running database migrations...");
  await runMigrations();

  console.log("[worker] Starting cancel listener bus...");
  await startCancelBus();

  console.log("[worker] Starting pg-boss...");
  const boss = await getBoss();

  await boss.work<StepExecuteJob>(
    QUEUE_NAMES.STEP_EXECUTE,
    { localConcurrency: Number(process.env.WORKER_CONCURRENCY || 10) },
    async (jobs) => {
      for (const job of jobs) {
        await handleExecuteStep(job.data);
      }
    }
  );

  await boss.work<BatchDispatchJob>(
    QUEUE_NAMES.BATCH_DISPATCH,
    { localConcurrency: 4 },
    async (jobs) => {
      for (const job of jobs) {
        await dispatchBatchSlots(job.data.batchId);
        await rollupBatchStatus(job.data.batchId);
      }
    }
  );

  await boss.work<ScheduleTriggerJob>(
    QUEUE_NAMES.SCHEDULE_TRIGGER,
    { localConcurrency: 2 },
    async (jobs) => {
      for (const job of jobs) {
        await triggerScheduleNow(job.data.scheduleId);
      }
    }
  );

  await boss.work<PrunePayloadsJob>(
    QUEUE_NAMES.MAINTENANCE_PRUNE,
    { localConcurrency: 1 },
    async (jobs) => {
      for (const job of jobs) {
        const cleaned = await pruneOldCompletedPayloads(job.data?.olderThanHours);
        console.log(`[worker] Pruned ${cleaned} completed step payloads.`);
      }
    }
  );

  await boss.schedule(
    QUEUE_NAMES.MAINTENANCE_PRUNE,
    "0 3 * * *",
    { olderThanHours: Number(process.env.PAYLOAD_RETENTION_HOURS || 48) },
    { key: "daily_payload_prune" }
  );

  await boss.work(
    QUEUE_NAMES.MAINTENANCE_RECLAIM_LEASES,
    { localConcurrency: 1 },
    async () => {
      const res = await reclaimExpiredAgentLeases();
      if (res.reclaimed > 0 || res.failed > 0) {
        console.log(
          `[worker] Reclaimed ${res.reclaimed} expired agent lease(s), failed ${res.failed}.`
        );
      }
    }
  );

  await boss.schedule(
    QUEUE_NAMES.MAINTENANCE_RECLAIM_LEASES,
    "* * * * *",
    {},
    { key: "reclaim_agent_leases" }
  );

  await boss.work<IntegrationDeliverJob>(
    QUEUE_NAMES.INTEGRATION_DELIVER,
    { localConcurrency: 4 },
    async (jobs) => {
      for (const job of jobs) {
        await deliverIntegrationJob(job.data.deliveryId);
      }
    }
  );

  const synced = await syncAllActiveSchedules();
  console.log(`[worker] Ready. Synced ${synced} active schedule(s).`);

  const shutdown = async () => {
    console.log("[worker] Shutting down gracefully...");
    await stopCancelBus();
    await stopBoss();
    await closeDb();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[worker] Fatal startup error:", err);
  process.exit(1);
});
