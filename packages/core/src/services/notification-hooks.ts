import crypto from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb } from "../db/client.js";
import { batches, stepRuns, tasks, workflows } from "../db/schema.js";
import type { TaskwareEvent } from "../integrations/types.js";
import { emitLifecycleEvent } from "./integrations.js";

function appBaseUrl(): string {
  return (process.env.TASKWARE_APP_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
}

export async function notifyBatchEvent(
  batchId: string,
  eventType:
    | "batch.started"
    | "batch.completed"
    | "batch.failed"
    | "batch.cancelled"
    | "batch.waiting_agent"
): Promise<void> {
  try {
    const db = getDb();
    const [row] = await db
      .select({
        id: batches.id,
        name: batches.name,
        status: batches.status,
        totalTasks: batches.totalTasks,
        completedTasks: batches.completedTasks,
        failedTasks: batches.failedTasks,
        startedAt: batches.startedAt,
        completedAt: batches.completedAt,
        notifications: batches.notifications,
        workflowId: workflows.id,
        workflowSlug: workflows.slug,
        workflowName: workflows.name,
      })
      .from(batches)
      .leftJoin(workflows, eq(batches.workflowId, workflows.id))
      .where(eq(batches.id, batchId))
      .limit(1);

    if (!row || !row.notifications || row.notifications.length === 0) return;

    let failures: TaskwareEvent["failures"] | undefined;
    if (eventType === "batch.failed") {
      const failedTasks = await db
        .select({
          id: tasks.id,
          errorSummary: tasks.errorSummary,
        })
        .from(tasks)
        .where(and(eq(tasks.batchId, batchId), eq(tasks.status, "FAILED")))
        .orderBy(asc(tasks.createdAt))
        .limit(3);

      const failedIds = failedTasks.map((t) => t.id);
      const failedSteps =
        failedIds.length > 0
          ? await db
              .select({ taskId: stepRuns.taskId, stepKey: stepRuns.stepKey })
              .from(stepRuns)
              .where(and(inArray(stepRuns.taskId, failedIds), eq(stepRuns.status, "FAILED")))
          : [];
      const stepByTask = new Map(failedSteps.map((s) => [s.taskId, s.stepKey]));

      failures = failedTasks.map((t) => ({
        taskId: t.id,
        stepKey: stepByTask.get(t.id) ?? null,
        error: t.errorSummary ?? "Task failed",
      }));
    }

    const avgDurationMs =
      row.startedAt && row.completedAt && row.totalTasks > 0
        ? Math.round((row.completedAt.getTime() - row.startedAt.getTime()) / row.totalTasks)
        : null;

    const event: TaskwareEvent = {
      id: crypto.randomUUID(),
      type: eventType,
      occurredAt: new Date().toISOString(),
      workflow: {
        id: row.workflowId ?? "",
        slug: row.workflowSlug ?? "unknown",
        name: row.workflowName ?? "Unknown Workflow",
      },
      batch: {
        id: row.id,
        name: row.name,
        status: row.status,
        total: row.totalTasks,
        completed: row.completedTasks,
        failed: row.failedTasks,
        avgDurationMs,
        dashboardUrl: `${appBaseUrl()}/batches/${row.id}`,
      },
      ...(failures ? { failures } : {}),
    };

    await emitLifecycleEvent(event, row.notifications, {
      entityType: "batch",
      entityId: row.id,
      dedupeOncePerEntity: eventType === "batch.waiting_agent",
    });
  } catch (err) {
    console.error(`[notifications] Failed emitting ${eventType} for batch ${batchId}:`, err);
  }
}

export async function notifyTaskEvent(
  taskId: string,
  eventType: "task.completed" | "task.failed" | "task.cancelled" | "task.waiting_agent",
  extra?: { stepKey?: string; stepRunId?: string }
): Promise<void> {
  try {
    const db = getDb();
    const [row] = await db
      .select({
        id: tasks.id,
        batchId: tasks.batchId,
        status: tasks.status,
        errorSummary: tasks.errorSummary,
        notifications: tasks.notifications,
        workflowId: workflows.id,
        workflowSlug: workflows.slug,
        workflowName: workflows.name,
      })
      .from(tasks)
      .leftJoin(workflows, eq(tasks.workflowId, workflows.id))
      .where(eq(tasks.id, taskId))
      .limit(1);

    if (!row) return;

    if (row.batchId && eventType === "task.waiting_agent") {
      await notifyBatchEvent(row.batchId, "batch.waiting_agent");
    }

    if (!row.notifications || row.notifications.length === 0) return;

    const event: TaskwareEvent = {
      id: crypto.randomUUID(),
      type: eventType,
      occurredAt: new Date().toISOString(),
      workflow: {
        id: row.workflowId ?? "",
        slug: row.workflowSlug ?? "unknown",
        name: row.workflowName ?? "Unknown Workflow",
      },
      task: {
        id: row.id,
        status: row.status,
        stepKey: extra?.stepKey,
        stepRunId: extra?.stepRunId,
        errorSummary: row.errorSummary,
        dashboardUrl: `${appBaseUrl()}/tasks/${row.id}`,
      },
    };

    await emitLifecycleEvent(event, row.notifications, {
      entityType: "task",
      entityId: row.id,
    });
  } catch (err) {
    console.error(`[notifications] Failed emitting ${eventType} for task ${taskId}:`, err);
  }
}
