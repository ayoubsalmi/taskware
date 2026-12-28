import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { getDb, getPool } from "../db/client.js";
import { batches, stepRuns, tasks, workflows, type NotificationBindingRow } from "../db/schema.js";
import { enqueueBatchDispatch, enqueueStepExecute } from "../queue/boss.js";
import {
  validateAgainstSchema,
  ValidationError,
  type SchemaValidationIssue,
} from "../validation/json-schema.js";
import { notifyBatchEvent } from "./notification-hooks.js";
import { computeInputFingerprint, resumeTask } from "./tasks.js";
import { getWorkflow } from "./workflows.js";

export async function createBatch(input: {
  workflowIdOrSlug: string;
  name: string;
  inputs: Record<string, unknown>[];
  concurrency?: number;
  triggerSource?: string;
  isTemplate?: boolean;
  parentBatchId?: string | null;
  notifications?: NotificationBindingRow[];
}) {
  const wf = await getWorkflow(input.workflowIdOrSlug);
  if (!wf) throw new Error(`Workflow "${input.workflowIdOrSlug}" not found.`);

  const activeSteps = wf.steps.filter((s) => s.isActive);
  if (activeSteps.length === 0) {
    throw new Error(`Workflow "${wf.name}" has no active steps.`);
  }

  const concurrency = Math.min(Math.max(1, Math.round(input.concurrency ?? 3)), 50);
  const isTemplate = Boolean(input.isTemplate);

  if (!Array.isArray(input.inputs)) {
    throw new ValidationError("Batch inputs must be a JSON array of objects.");
  }

  const issues: SchemaValidationIssue[] = [];
  for (let i = 0; i < input.inputs.length; i++) {
    const item = input.inputs[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      issues.push({
        index: i,
        path: `$[${i}]`,
        message: "Each batch input item must be a JSON object.",
      });
      continue;
    }
    const check = validateAgainstSchema(wf.inputSchema, item);
    if (!check.valid) {
      for (const e of check.errors) {
        issues.push({
          index: i,
          path: `$[${i}]${e.path === "$" ? "" : e.path}`,
          message: e.message,
        });
      }
    }
  }

  if (issues.length > 0) {
    throw new ValidationError(
      `Batch inputs failed workflow "${wf.slug}" inputSchema validation (${issues.length} issue(s)).`,
      issues
    );
  }

  const cleanInputs = input.inputs;
  const db = getDb();

  const batch = await db.transaction(async (tx) => {
    const [b] = await tx
      .insert(batches)
      .values({
        workflowId: wf.id,
        parentBatchId: input.parentBatchId ?? null,
        name: input.name.trim() || `${wf.name} Batch`,
        triggerSource: input.triggerSource ?? "UI",
        isTemplate,
        concurrency,
        inputsRaw: cleanInputs,
        notifications: input.notifications ?? wf.defaultNotifications ?? [],
        status: isTemplate ? "PENDING" : cleanInputs.length === 0 ? "COMPLETED" : "RUNNING",
        totalTasks: cleanInputs.length,
        completedTasks: 0,
        failedTasks: 0,
        startedAt: isTemplate ? null : new Date(),
        completedAt: !isTemplate && cleanInputs.length === 0 ? new Date() : null,
      })
      .returning();

    if (!isTemplate && cleanInputs.length > 0) {
      const taskRows = await tx
        .insert(tasks)
        .values(
          cleanInputs.map((data) => ({
            workflowId: wf.id,
            batchId: b.id,
            triggerSource: "BATCH",
            inputData: data,
            inputFingerprint: computeInputFingerprint(data),
            status: "PENDING",
          }))
        )
        .returning();

      const actionValues = taskRows.flatMap((t) =>
        activeSteps.map((s, idx) => ({
          taskId: t.id,
          workflowStepId: s.id ?? null,
          stepKey: s.stepKey,
          stepName: s.name,
          orderIndex: s.orderIndex ?? idx + 1,
          status: "PENDING",
          attempt: 0,
          logs: [],
        }))
      );

      if (actionValues.length > 0) {
        await tx.insert(stepRuns).values(actionValues);
      }
    }

    return b;
  });

  if (!isTemplate && cleanInputs.length > 0) {
    await enqueueBatchDispatch(batch.id);
    await notifyBatchEvent(batch.id, "batch.started");
  }

  return batch;
}

export async function dispatchBatchSlots(batchId: string): Promise<number> {
  const db = getDb();
  const [batch] = await db.select().from(batches).where(eq(batches.id, batchId)).limit(1);
  if (!batch || batch.isTemplate || batch.status === "CANCELLED") return 0;

  const taskRows = await db
    .select({ id: tasks.id, status: tasks.status })
    .from(tasks)
    .where(eq(tasks.batchId, batchId))
    .orderBy(asc(tasks.createdAt));

  const runningCount = taskRows.filter((t) => t.status === "RUNNING").length;
  const availableSlots = Math.max(0, batch.concurrency - runningCount);
  if (availableSlots === 0) return 0;

  const pendingTasks = taskRows.filter((t) => t.status === "PENDING").slice(0, availableSlots);
  let launched = 0;

  for (const task of pendingTasks) {
    const steps = await db
      .select()
      .from(stepRuns)
      .where(eq(stepRuns.taskId, task.id))
      .orderBy(asc(stepRuns.orderIndex));

    const nextStep = steps.find((s) => s.status === "PENDING");
    if (!nextStep) continue;

    await db
      .update(tasks)
      .set({ status: "RUNNING", startedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(tasks.id, task.id), eq(tasks.status, "PENDING")));

    await enqueueStepExecute({ stepRunId: nextStep.id, taskId: task.id });
    launched++;
  }

  return launched;
}

export async function rollupBatchStatus(batchId: string) {
  const db = getDb();
  const [batch] = await db.select().from(batches).where(eq(batches.id, batchId)).limit(1);
  if (!batch || batch.isTemplate) return null;

  const taskRows = await db
    .select({ status: tasks.status })
    .from(tasks)
    .where(eq(tasks.batchId, batchId));

  const total = taskRows.length;
  const completed = taskRows.filter((t) => t.status === "COMPLETED").length;
  const failed = taskRows.filter((t) => t.status === "FAILED").length;
  const cancelled = taskRows.filter((t) => t.status === "CANCELLED").length;
  const active = taskRows.filter((t) => t.status === "RUNNING" || t.status === "PENDING").length;

  let status = batch.status;
  if (total === 0) {
    status = "COMPLETED";
  } else if (batch.status === "CANCELLED" && active === 0) {
    status = "CANCELLED";
  } else if (active > 0) {
    status = "RUNNING";
  } else if (failed > 0) {
    status = "FAILED";
  } else if (cancelled > 0 && completed === 0) {
    status = "CANCELLED";
  } else {
    status = "COMPLETED";
  }

  const prevStatus = batch.status;
  const isFinished = status === "COMPLETED" || status === "FAILED" || status === "CANCELLED";

  const [updated] = await db
    .update(batches)
    .set({
      totalTasks: total,
      completedTasks: completed,
      failedTasks: failed,
      status,
      completedAt: isFinished ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(eq(batches.id, batchId))
    .returning();

  if (prevStatus !== status && isFinished) {
    const eventType =
      status === "COMPLETED"
        ? "batch.completed"
        : status === "FAILED"
          ? "batch.failed"
          : "batch.cancelled";
    await notifyBatchEvent(batchId, eventType);
  }

  return updated;
}

export async function retryBatchFailed(batchId: string) {
  const db = getDb();
  const failedTasks = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.batchId, batchId), eq(tasks.status, "FAILED")));

  if (failedTasks.length === 0) {
    return { batchId, retriedCount: 0, status: "COMPLETED" as const };
  }

  for (const t of failedTasks) {
    await resumeTask(t.id, { enqueue: false });
  }

  await db
    .update(batches)
    .set({ status: "RUNNING", completedAt: null, updatedAt: new Date() })
    .where(eq(batches.id, batchId));

  await enqueueBatchDispatch(batchId);

  return { batchId, retriedCount: failedTasks.length, status: "RUNNING" as const };
}

export async function cancelBatch(batchId: string) {
  const db = getDb();
  const now = new Date();

  const activeTasks = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.batchId, batchId), inArray(tasks.status, ["PENDING", "RUNNING"])));

  const taskIds = activeTasks.map((t) => t.id);

  await db
    .update(batches)
    .set({ status: "CANCELLED", cancelledAt: now, updatedAt: now })
    .where(eq(batches.id, batchId));

  if (taskIds.length > 0) {
    await db
      .update(tasks)
      .set({ status: "CANCELLED", cancelledAt: now, updatedAt: now })
      .where(inArray(tasks.id, taskIds));

    await db
      .update(stepRuns)
      .set({ status: "CANCELLED", leaseExpiresAt: null, updatedAt: now })
      .where(
        and(
          inArray(stepRuns.taskId, taskIds),
          inArray(stepRuns.status, ["PENDING", "RUNNING", "WAITING_AGENT"])
        )
      );

    const pool = getPool();
    for (const tid of taskIds) {
      await pool.query("SELECT pg_notify('taskware_cancel', $1)", [tid]);
    }
  }

  await notifyBatchEvent(batchId, "batch.cancelled");

  return { cancelled: true, batchId, cancelledTasks: taskIds.length };
}

export async function listBatches(options?: { status?: string; limit?: number }) {
  const db = getDb();
  const conditions = [eq(batches.isTemplate, false)];
  if (options?.status && options.status !== "ALL") {
    conditions.push(eq(batches.status, options.status));
  }

  return db
    .select({
      id: batches.id,
      workflowId: batches.workflowId,
      workflowName: workflows.name,
      workflowSlug: workflows.slug,
      parentBatchId: batches.parentBatchId,
      name: batches.name,
      triggerSource: batches.triggerSource,
      concurrency: batches.concurrency,
      status: batches.status,
      totalTasks: batches.totalTasks,
      completedTasks: batches.completedTasks,
      failedTasks: batches.failedTasks,
      startedAt: batches.startedAt,
      completedAt: batches.completedAt,
      createdAt: batches.createdAt,
    })
    .from(batches)
    .leftJoin(workflows, eq(batches.workflowId, workflows.id))
    .where(and(...conditions))
    .orderBy(desc(batches.createdAt))
    .limit(options?.limit ?? 100);
}

export async function getBatchDetails(batchId: string) {
  const db = getDb();
  const [batch] = await db
    .select({
      id: batches.id,
      workflowId: batches.workflowId,
      workflowName: workflows.name,
      workflowSlug: workflows.slug,
      parentBatchId: batches.parentBatchId,
      name: batches.name,
      triggerSource: batches.triggerSource,
      isTemplate: batches.isTemplate,
      concurrency: batches.concurrency,
      inputsRaw: batches.inputsRaw,
      status: batches.status,
      totalTasks: batches.totalTasks,
      completedTasks: batches.completedTasks,
      failedTasks: batches.failedTasks,
      startedAt: batches.startedAt,
      completedAt: batches.completedAt,
      cancelledAt: batches.cancelledAt,
      createdAt: batches.createdAt,
      updatedAt: batches.updatedAt,
    })
    .from(batches)
    .leftJoin(workflows, eq(batches.workflowId, workflows.id))
    .where(eq(batches.id, batchId))
    .limit(1);

  if (!batch) return null;

  const taskRows = await db
    .select()
    .from(tasks)
    .where(eq(tasks.batchId, batchId))
    .orderBy(asc(tasks.createdAt));

  const taskIds = taskRows.map((t) => t.id);
  const steps =
    taskIds.length > 0
      ? await db
          .select({
            id: stepRuns.id,
            taskId: stepRuns.taskId,
            stepKey: stepRuns.stepKey,
            stepName: stepRuns.stepName,
            orderIndex: stepRuns.orderIndex,
            status: stepRuns.status,
            durationMs: stepRuns.durationMs,
            outputData: stepRuns.outputData,
          })
          .from(stepRuns)
          .where(inArray(stepRuns.taskId, taskIds))
          .orderBy(asc(stepRuns.orderIndex))
      : [];

  const stepsByTask = new Map<string, typeof steps>();
  for (const s of steps) {
    const arr = stepsByTask.get(s.taskId) ?? [];
    arr.push(s);
    stepsByTask.set(s.taskId, arr);
  }

  let totalDuration = 0;
  let durationCount = 0;

  const mappedTasks = taskRows.map((t) => {
    const tSteps = stepsByTask.get(t.id) ?? [];
    const activeStep =
      tSteps.find((s) => s.status === "FAILED") ??
      tSteps.find((s) => s.status === "WAITING_AGENT") ??
      tSteps.find((s) => s.status === "RUNNING") ??
      tSteps.find((s) => s.status === "PENDING") ??
      tSteps[tSteps.length - 1];

    if (t.startedAt && t.completedAt) {
      totalDuration += t.completedAt.getTime() - t.startedAt.getTime();
      durationCount++;
    }

    return {
      id: t.id,
      status: t.status,
      inputData: t.inputData,
      errorSummary: t.errorSummary,
      currentStep: activeStep ? `${activeStep.stepName} (${activeStep.status})` : "Pending",
      failedStepKey: t.status === "FAILED" ? activeStep?.stepKey ?? null : null,
      failedStepRunId: t.status === "FAILED" ? activeStep?.id ?? null : null,
      startedAt: t.startedAt,
      completedAt: t.completedAt,
      createdAt: t.createdAt,
    };
  });

  const childRuns = batch.isTemplate
    ? await db
        .select()
        .from(batches)
        .where(eq(batches.parentBatchId, batch.id))
        .orderBy(desc(batches.createdAt))
        .limit(50)
    : [];

  const avgDurationMs = durationCount > 0 ? Math.round(totalDuration / durationCount) : null;
  const doneCount = mappedTasks.filter(
    (t) => t.status === "COMPLETED" || t.status === "FAILED" || t.status === "CANCELLED"
  ).length;
  const progressPercent =
    mappedTasks.length > 0 ? Math.round((doneCount / mappedTasks.length) * 100) : 0;

  return {
    ...batch,
    progressPercent,
    avgDurationMs,
    tasks: mappedTasks,
    childRuns,
  };
}

export function escapeCsvCell(val: unknown): string {
  let str =
    val === null || val === undefined
      ? ""
      : typeof val === "object"
        ? JSON.stringify(val)
        : String(val);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function exportBatchResults(
  batchId: string,
  format: "json" | "csv" = "json"
) {
  const details = await getBatchDetails(batchId);
  if (!details) return null;

  const db = getDb();
  const taskIds = details.tasks.map((t) => t.id);
  const lastOutputs = new Map<string, unknown>();

  if (taskIds.length > 0) {
    const allSteps = await db
      .select({
        taskId: stepRuns.taskId,
        orderIndex: stepRuns.orderIndex,
        status: stepRuns.status,
        outputData: stepRuns.outputData,
      })
      .from(stepRuns)
      .where(inArray(stepRuns.taskId, taskIds))
      .orderBy(asc(stepRuns.orderIndex));

    for (const s of allSteps) {
      if (s.status === "COMPLETED" && s.outputData !== null && s.outputData !== undefined) {
        lastOutputs.set(s.taskId, s.outputData);
      }
    }
  }

  const rows = details.tasks.map((t) => ({
    taskId: t.id,
    status: t.status,
    errorSummary: t.errorSummary ?? "",
    input: t.inputData,
    output: lastOutputs.get(t.id) ?? null,
    startedAt: t.startedAt?.toISOString() ?? "",
    completedAt: t.completedAt?.toISOString() ?? "",
  }));

  if (format === "json") {
    return {
      contentType: "application/json",
      filename: `batch-${details.id.slice(0, 8)}.json`,
      body: JSON.stringify({ batchId: details.id, name: details.name, status: details.status, rows }, null, 2),
    };
  }

  const header = ["taskId", "status", "errorSummary", "input", "output", "startedAt", "completedAt"].join(",");
  const lines = rows.map((r) =>
    [r.taskId, r.status, r.errorSummary, r.input, r.output, r.startedAt, r.completedAt]
      .map(escapeCsvCell)
      .join(",")
  );

  return {
    contentType: "text/csv; charset=utf-8",
    filename: `batch-${details.id.slice(0, 8)}.csv`,
    body: [header, ...lines].join("\n"),
  };
}
