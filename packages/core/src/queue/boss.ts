import { PgBoss } from "pg-boss";
import { getDatabaseUrl } from "../db/client.js";

export const QUEUE_NAMES = {
  BATCH_DISPATCH: "batch.dispatch",
  STEP_EXECUTE: "step.execute",
  SCHEDULE_TRIGGER: "schedule.trigger",
  MAINTENANCE_PRUNE: "maintenance.prune-payloads",
  MAINTENANCE_RECLAIM_LEASES: "maintenance.reclaim-leases",
  INTEGRATION_DELIVER: "integration.deliver",
} as const;

export interface IntegrationDeliverJob {
  deliveryId: string;
}

export interface BatchDispatchJob {
  batchId: string;
}

export interface StepExecuteJob {
  stepRunId: string;
  taskId: string;
  inputOverride?: unknown;
}

export interface ScheduleTriggerJob {
  scheduleId: string;
}

export interface PrunePayloadsJob {
  olderThanHours?: number;
}

let bossInstance: PgBoss | null = null;
let bossStartPromise: Promise<PgBoss> | null = null;

export async function getBoss(): Promise<PgBoss> {
  if (bossInstance) return bossInstance;
  if (!bossStartPromise) {
    bossStartPromise = (async () => {
      const boss = new PgBoss({
        connectionString: getDatabaseUrl(),
        schema: process.env.PGBOSS_SCHEMA || "pgboss",
      });
      boss.on("error", (err) => {
        console.error("[pg-boss] error:", err);
      });
      await boss.start();
      for (const queueName of Object.values(QUEUE_NAMES)) {
        await boss.createQueue(queueName);
      }
      bossInstance = boss;
      return boss;
    })();
  }
  return bossStartPromise;
}

export async function stopBoss(): Promise<void> {
  if (bossInstance) {
    await bossInstance.stop({ graceful: true, timeout: 10000 });
    bossInstance = null;
    bossStartPromise = null;
  }
}

export async function enqueueBatchDispatch(batchId: string): Promise<string | null> {
  const boss = await getBoss();
  return boss.send(
    QUEUE_NAMES.BATCH_DISPATCH,
    { batchId } satisfies BatchDispatchJob,
    { singletonKey: batchId }
  );
}

export async function enqueueStepExecute(
  payload: StepExecuteJob,
  options?: { startAfterSeconds?: number }
): Promise<string | null> {
  const boss = await getBoss();
  return boss.send(QUEUE_NAMES.STEP_EXECUTE, payload, {
    singletonKey: payload.stepRunId,
    ...(options?.startAfterSeconds && options.startAfterSeconds > 0
      ? { startAfter: options.startAfterSeconds }
      : {}),
  });
}

export async function syncScheduleInBoss(
  scheduleId: string,
  cronExpression: string,
  isActive: boolean
): Promise<void> {
  const boss = await getBoss();
  const key = `schedule_${scheduleId}`;
  if (isActive) {
    await boss.schedule(
      QUEUE_NAMES.SCHEDULE_TRIGGER,
      cronExpression,
      { scheduleId } satisfies ScheduleTriggerJob,
      { key }
    );
  } else {
    await boss.unschedule(QUEUE_NAMES.SCHEDULE_TRIGGER, key);
  }
}

export async function removeScheduleFromBoss(scheduleId: string): Promise<void> {
  const boss = await getBoss();
  await boss.unschedule(QUEUE_NAMES.SCHEDULE_TRIGGER, `schedule_${scheduleId}`);
}

export async function enqueueIntegrationDeliver(
  deliveryId: string,
  options?: { singletonKey?: string; startAfterSeconds?: number }
): Promise<string | null> {
  const boss = await getBoss();
  return boss.send(
    QUEUE_NAMES.INTEGRATION_DELIVER,
    { deliveryId } satisfies IntegrationDeliverJob,
    {
      ...(options?.singletonKey ? { singletonKey: options.singletonKey } : {}),
      ...(options?.startAfterSeconds && options.startAfterSeconds > 0
        ? { startAfter: options.startAfterSeconds }
        : {}),
    }
  );
}
