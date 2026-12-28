import { and, asc, eq } from "drizzle-orm";
import { getDb } from "../db/client.js";
import { stepRuns, tasks } from "../db/schema.js";
import { publishLiveEvent } from "../events/live-bus.js";
import { enqueueBatchDispatch, enqueueStepExecute } from "../queue/boss.js";
import { rollupBatchStatus } from "../services/batches.js";
import { notifyTaskEvent } from "../services/notification-hooks.js";
import { resolveEffectiveDeps } from "./graph.js";

const DONE_STATUSES = new Set(["COMPLETED", "SKIPPED"]);

/**
 * Evaluates a Task's DAG dependencies and enqueues every newly unblocked PENDING step.
 * If all steps are COMPLETED or SKIPPED, atomically marks the Task COMPLETED and rolls up its Batch.
 */
export async function scheduleReadySteps(
  taskId: string,
  options?: { inputOverrideStepId?: string; inputOverride?: unknown }
): Promise<{ enqueued: number; completed: boolean }> {
  const db = getDb();
  const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId)).limit(1);
  if (!task || task.status === "CANCELLED" || task.status === "FAILED") {
    return { enqueued: 0, completed: false };
  }

  const steps = await db
    .select()
    .from(stepRuns)
    .where(eq(stepRuns.taskId, taskId))
    .orderBy(asc(stepRuns.orderIndex));

  if (steps.length === 0) return { enqueued: 0, completed: false };
  if (steps.some((s) => s.status === "FAILED")) {
    return { enqueued: 0, completed: false };
  }

  const effectiveDeps = resolveEffectiveDeps(steps);
  const statusByKey = new Map(steps.map((s) => [s.stepKey, s.status]));

  let enqueued = 0;
  for (const s of steps) {
    if (s.status !== "PENDING") continue;
    const deps = effectiveDeps.get(s.stepKey) ?? [];
    const ready = deps.every((d) => DONE_STATUSES.has(statusByKey.get(d) ?? ""));
    if (ready) {
      await enqueueStepExecute({
        stepRunId: s.id,
        taskId: task.id,
        ...(options?.inputOverrideStepId === s.id && options.inputOverride !== undefined
          ? { inputOverride: options.inputOverride }
          : {}),
      });
      enqueued++;
    }
  }

  if (steps.every((s) => DONE_STATUSES.has(s.status))) {
    const now = new Date();
    const [updated] = await db
      .update(tasks)
      .set({
        status: "COMPLETED",
        errorSummary: null,
        completedAt: now,
        updatedAt: now,
      })
      .where(and(eq(tasks.id, task.id), eq(tasks.status, "RUNNING")))
      .returning();

    if (updated) {
      await publishLiveEvent({
        type: "task",
        taskId: task.id,
        batchId: task.batchId,
        status: "COMPLETED",
      });
      if (task.batchId) {
        await rollupBatchStatus(task.batchId);
        await enqueueBatchDispatch(task.batchId);
      }
      await notifyTaskEvent(task.id, "task.completed");
      return { enqueued, completed: true };
    }
  }

  return { enqueued, completed: false };
}
