import { desc, eq } from "drizzle-orm";
import { getDb } from "../db/client.js";
import { batches, schedules, workflows, type NotificationBindingRow } from "../db/schema.js";
import { removeScheduleFromBoss, syncScheduleInBoss } from "../queue/boss.js";
import { getNextRunDate, isValidCron } from "../utils/cron.js";
import { createBatch } from "./batches.js";

export async function listSchedules() {
  const db = getDb();
  return db
    .select({
      id: schedules.id,
      workflowId: schedules.workflowId,
      workflowName: workflows.name,
      batchId: schedules.batchId,
      batchName: batches.name,
      name: schedules.name,
      cronExpression: schedules.cronExpression,
      isActive: schedules.isActive,
      lastRunAt: schedules.lastRunAt,
      nextRunAt: schedules.nextRunAt,
      createdAt: schedules.createdAt,
    })
    .from(schedules)
    .leftJoin(workflows, eq(schedules.workflowId, workflows.id))
    .leftJoin(batches, eq(schedules.batchId, batches.id))
    .orderBy(desc(schedules.createdAt));
}

export async function createSchedule(input: {
  workflowIdOrSlug: string;
  batchId?: string;
  name: string;
  cronExpression: string;
  inputs?: Record<string, unknown>[];
  concurrency?: number;
  isActive?: boolean;
  notifications?: NotificationBindingRow[];
}) {
  if (!isValidCron(input.cronExpression)) {
    throw new Error("Invalid 5-field cron expression.");
  }

  let batchId = input.batchId;
  let workflowId: string;

  const db = getDb();
  if (batchId) {
    const [existing] = await db.select().from(batches).where(eq(batches.id, batchId)).limit(1);
    if (!existing) throw new Error(`Batch "${batchId}" not found.`);
    workflowId = existing.workflowId;
  } else {
    const tpl = await createBatch({
      workflowIdOrSlug: input.workflowIdOrSlug,
      name: input.name,
      inputs: input.inputs ?? [],
      concurrency: input.concurrency ?? 3,
      triggerSource: "SCHEDULE",
      isTemplate: true,
      ...(input.notifications !== undefined ? { notifications: input.notifications } : {}),
    });
    batchId = tpl.id;
    workflowId = tpl.workflowId;
  }

  const isActive = input.isActive ?? true;
  const nextRunAt = isActive ? getNextRunDate(input.cronExpression) : null;

  const [schedule] = await db
    .insert(schedules)
    .values({
      workflowId,
      batchId,
      name: input.name.trim(),
      cronExpression: input.cronExpression.trim(),
      isActive,
      nextRunAt,
    })
    .returning();

  await syncScheduleInBoss(schedule.id, schedule.cronExpression, schedule.isActive);
  return schedule;
}

export async function toggleSchedule(id: string, isActive: boolean) {
  const db = getDb();
  const [existing] = await db.select().from(schedules).where(eq(schedules.id, id)).limit(1);
  if (!existing) return null;

  const nextRunAt = isActive ? getNextRunDate(existing.cronExpression) : null;
  const [updated] = await db
    .update(schedules)
    .set({ isActive, nextRunAt })
    .where(eq(schedules.id, id))
    .returning();

  await syncScheduleInBoss(updated.id, updated.cronExpression, updated.isActive);
  return updated;
}

export async function deleteSchedule(id: string): Promise<boolean> {
  const db = getDb();
  const [deleted] = await db
    .delete(schedules)
    .where(eq(schedules.id, id))
    .returning({ id: schedules.id });
  if (!deleted) return false;
  await removeScheduleFromBoss(id);
  return true;
}

export async function triggerScheduleNow(scheduleId: string) {
  const db = getDb();
  const [sched] = await db
    .select()
    .from(schedules)
    .where(eq(schedules.id, scheduleId))
    .limit(1);
  if (!sched) throw new Error(`Schedule "${scheduleId}" not found.`);

  const [parent] = await db
    .select()
    .from(batches)
    .where(eq(batches.id, sched.batchId))
    .limit(1);
  if (!parent) throw new Error(`Parent template batch "${sched.batchId}" not found.`);

  const now = new Date();
  let nextRunAt: Date | null = null;
  try {
    nextRunAt = getNextRunDate(sched.cronExpression, now);
  } catch {
    nextRunAt = null;
  }

  await db
    .update(schedules)
    .set({ lastRunAt: now, nextRunAt })
    .where(eq(schedules.id, sched.id));

  const runBatch = await createBatch({
    workflowIdOrSlug: sched.workflowId,
    name: `${parent.name} (${now.toISOString().slice(0, 16).replace("T", " ")})`,
    inputs: parent.inputsRaw ?? [],
    concurrency: parent.concurrency,
    triggerSource: "SCHEDULE",
    isTemplate: false,
    parentBatchId: parent.id,
    notifications: parent.notifications ?? [],
  });

  return { scheduleId: sched.id, batchId: runBatch.id, nextRunAt };
}

export async function syncAllActiveSchedules(): Promise<number> {
  const db = getDb();
  const rows = await db.select().from(schedules).where(eq(schedules.isActive, true));
  for (const sched of rows) {
    await syncScheduleInBoss(sched.id, sched.cronExpression, true);
  }
  return rows.length;
}
