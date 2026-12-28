import crypto from "node:crypto";
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { getDb, getPool } from "../db/client.js";
import { stepRuns, tasks, workflows, workflowSteps, type NotificationBindingRow } from "../db/schema.js";
import { scheduleReadySteps } from "../dag/scheduler.js";
import { enqueueBatchDispatch, enqueueStepExecute } from "../queue/boss.js";
import { validateAgainstSchema, ValidationError } from "../validation/json-schema.js";
import { notifyTaskEvent } from "./notification-hooks.js";
import { getWorkflow } from "./workflows.js";

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      out[key] = canonicalize((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

export function computeInputFingerprint(input: unknown): string {
  const canonical = JSON.stringify(canonicalize(input ?? {}));
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

export async function findResumableFailedTask(workflowId: string, fingerprint: string) {
  const db = getDb();
  const candidates = await db
    .select()
    .from(tasks)
    .where(
      and(
        eq(tasks.workflowId, workflowId),
        eq(tasks.inputFingerprint, fingerprint),
        eq(tasks.status, "FAILED")
      )
    )
    .orderBy(desc(tasks.createdAt))
    .limit(5);

  for (const task of candidates) {
    const steps = await db
      .select()
      .from(stepRuns)
      .where(eq(stepRuns.taskId, task.id))
      .orderBy(asc(stepRuns.orderIndex));

    const hasPrunedCompleted = steps.some((s) => s.status === "COMPLETED" && s.payloadPruned);
    if (!hasPrunedCompleted) {
      return { task, steps };
    }
  }
  return null;
}

export async function createTask(input: {
  workflowIdOrSlug: string;
  inputData: Record<string, unknown>;
  triggerSource?: string;
  batchId?: string | null;
  autoResume?: boolean;
  enqueueImmediately?: boolean;
  notifications?: NotificationBindingRow[];
}) {
  const wf = await getWorkflow(input.workflowIdOrSlug);
  if (!wf) throw new Error(`Workflow "${input.workflowIdOrSlug}" not found.`);

  const activeSteps = wf.steps.filter((s) => s.isActive);
  if (activeSteps.length === 0) {
    throw new Error(`Workflow "${wf.name}" has no active steps.`);
  }

  const inputCheck = validateAgainstSchema(wf.inputSchema, input.inputData ?? {});
  if (!inputCheck.valid) {
    throw new ValidationError(
      `Task input failed workflow "${wf.slug}" inputSchema validation.`,
      inputCheck.errors
    );
  }

  const fingerprint = computeInputFingerprint(input.inputData);

  if (input.autoResume && !input.batchId) {
    const resumable = await findResumableFailedTask(wf.id, fingerprint);
    if (resumable) {
      const resumed = await resumeTask(resumable.task.id);
      return {
        taskId: resumable.task.id,
        workflowId: wf.id,
        workflowSlug: wf.slug,
        resumed: true,
        resumedFromStep: resumed.resumedFromStep,
        status: "RUNNING" as const,
      };
    }
  }

  const db = getDb();
  const created = await db.transaction(async (tx) => {
    const [task] = await tx
      .insert(tasks)
      .values({
        workflowId: wf.id,
        batchId: input.batchId ?? null,
        triggerSource: input.triggerSource ?? "UI",
        inputData: input.inputData ?? {},
        inputFingerprint: fingerprint,
        notifications: input.batchId
          ? (input.notifications ?? [])
          : (input.notifications ?? wf.defaultNotifications ?? []),
        status: "PENDING",
      })
      .returning();

    const seededSteps = await tx
      .insert(stepRuns)
      .values(
        activeSteps.map((s, idx) => ({
          taskId: task.id,
          workflowStepId: s.id ?? null,
          stepKey: s.stepKey,
          stepName: s.name,
          orderIndex: s.orderIndex ?? idx + 1,
          dependsOn: s.dependsOn ?? null,
          status: "PENDING",
          attempt: 0,
          logs: [],
        }))
      )
      .returning();

    seededSteps.sort((a, b) => a.orderIndex - b.orderIndex);
    return { task, seededSteps };
  });

  const shouldEnqueue = input.enqueueImmediately ?? !input.batchId;
  if (shouldEnqueue && created.seededSteps[0]) {
    await db
      .update(tasks)
      .set({ status: "RUNNING", startedAt: new Date(), updatedAt: new Date() })
      .where(eq(tasks.id, created.task.id));
    await scheduleReadySteps(created.task.id);
  }

  return {
    taskId: created.task.id,
    workflowId: wf.id,
    workflowSlug: wf.slug,
    resumed: false,
    resumedFromStep: null as string | null,
    status: shouldEnqueue ? ("RUNNING" as const) : ("PENDING" as const),
  };
}

export async function resumeTask(taskId: string, options?: { enqueue?: boolean }) {
  const db = getDb();
  const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId)).limit(1);
  if (!task) throw new Error(`Task "${taskId}" not found.`);

  const steps = await db
    .select()
    .from(stepRuns)
    .where(eq(stepRuns.taskId, taskId))
    .orderBy(asc(stepRuns.orderIndex));

  const failedIds = steps
    .filter((s) => s.status === "FAILED" || s.status === "CANCELLED")
    .map((s) => s.id);

  if (failedIds.length > 0) {
    await db
      .update(stepRuns)
      .set({
        status: "PENDING",
        claimedBy: null,
        leaseExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(inArray(stepRuns.id, failedIds));
  }

  const nextStep = steps.find((s) => s.status !== "COMPLETED");
  if (!nextStep) {
    await db
      .update(tasks)
      .set({
        status: "COMPLETED",
        errorSummary: null,
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(tasks.id, taskId));
    return { taskId, resumedFromStep: null, status: "COMPLETED" as const };
  }

  const enqueue = options?.enqueue ?? true;
  await db
    .update(tasks)
    .set({
      status: enqueue ? "RUNNING" : "PENDING",
      errorSummary: null,
      cancelledAt: null,
      completedAt: null,
      updatedAt: new Date(),
    })
    .where(eq(tasks.id, taskId));

  if (enqueue) {
    await scheduleReadySteps(taskId);
  }

  return {
    taskId,
    resumedFromStep: nextStep.stepKey,
    status: enqueue ? ("RUNNING" as const) : ("PENDING" as const),
  };
}

export async function retryStep(
  stepRunId: string,
  inputOverride?: Record<string, unknown>
) {
  const db = getDb();
  const [step] = await db.select().from(stepRuns).where(eq(stepRuns.id, stepRunId)).limit(1);
  if (!step) throw new Error(`Step run "${stepRunId}" not found.`);

  await db
    .update(stepRuns)
    .set({
      status: "PENDING",
      claimedBy: null,
      leaseExpiresAt: null,
      ...(inputOverride !== undefined ? { inputData: inputOverride } : {}),
      completedAt: null,
      updatedAt: new Date(),
    })
    .where(eq(stepRuns.id, stepRunId));

  const [task] = await db
    .update(tasks)
    .set({
      status: "RUNNING",
      errorSummary: null,
      cancelledAt: null,
      completedAt: null,
      updatedAt: new Date(),
    })
    .where(eq(tasks.id, step.taskId))
    .returning();

  await enqueueStepExecute({
    stepRunId: step.id,
    taskId: step.taskId,
    ...(inputOverride !== undefined ? { inputOverride } : {}),
  });

  if (task?.batchId) {
    await enqueueBatchDispatch(task.batchId);
  }

  return { stepRunId: step.id, taskId: step.taskId, status: "PENDING" as const };
}

export async function cancelTask(taskId: string) {
  const db = getDb();
  const now = new Date();
  const [task] = await db
    .update(tasks)
    .set({ status: "CANCELLED", cancelledAt: now, updatedAt: now })
    .where(and(eq(tasks.id, taskId), ne(tasks.status, "COMPLETED")))
    .returning();

  if (!task) return { cancelled: false, taskId };

  await db
    .update(stepRuns)
    .set({ status: "CANCELLED", leaseExpiresAt: null, updatedAt: now })
    .where(
      and(
        eq(stepRuns.taskId, taskId),
        inArray(stepRuns.status, ["PENDING", "RUNNING", "WAITING_AGENT"])
      )
    );

  const pool = getPool();
  await pool.query("SELECT pg_notify('taskware_cancel', $1)", [taskId]);

  await notifyTaskEvent(taskId, "task.cancelled");

  return { cancelled: true, taskId };
}

export async function listTasks(options?: {
  status?: string;
  workflowId?: string;
  batchId?: string;
  limit?: number;
}) {
  const db = getDb();
  const conditions = [];
  if (options?.status && options.status !== "ALL") {
    conditions.push(eq(tasks.status, options.status));
  }
  if (options?.workflowId) {
    conditions.push(eq(tasks.workflowId, options.workflowId));
  }
  if (options?.batchId) {
    conditions.push(eq(tasks.batchId, options.batchId));
  }

  return db
    .select({
      id: tasks.id,
      workflowId: tasks.workflowId,
      workflowName: workflows.name,
      workflowSlug: workflows.slug,
      batchId: tasks.batchId,
      triggerSource: tasks.triggerSource,
      inputData: tasks.inputData,
      status: tasks.status,
      errorSummary: tasks.errorSummary,
      startedAt: tasks.startedAt,
      completedAt: tasks.completedAt,
      createdAt: tasks.createdAt,
    })
    .from(tasks)
    .leftJoin(workflows, eq(tasks.workflowId, workflows.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(tasks.createdAt))
    .limit(options?.limit ?? 100);
}

export async function getTaskDetails(
  taskId: string,
  options?: { includePayloads?: boolean }
) {
  const includePayloads = options?.includePayloads ?? true;
  const db = getDb();

  const [task] = await db
    .select({
      id: tasks.id,
      workflowId: tasks.workflowId,
      workflowName: workflows.name,
      workflowSlug: workflows.slug,
      batchId: tasks.batchId,
      triggerSource: tasks.triggerSource,
      inputData: tasks.inputData,
      inputFingerprint: tasks.inputFingerprint,
      status: tasks.status,
      errorSummary: tasks.errorSummary,
      startedAt: tasks.startedAt,
      completedAt: tasks.completedAt,
      cancelledAt: tasks.cancelledAt,
      createdAt: tasks.createdAt,
      updatedAt: tasks.updatedAt,
    })
    .from(tasks)
    .leftJoin(workflows, eq(tasks.workflowId, workflows.id))
    .where(eq(tasks.id, taskId))
    .limit(1);

  if (!task) return null;

  const steps = await db
    .select({
      id: stepRuns.id,
      stepKey: stepRuns.stepKey,
      stepName: stepRuns.stepName,
      orderIndex: stepRuns.orderIndex,
      dependsOn: stepRuns.dependsOn,
      status: stepRuns.status,
      attempt: stepRuns.attempt,
      httpStatus: stepRuns.httpStatus,
      durationMs: stepRuns.durationMs,
      payloadPruned: stepRuns.payloadPruned,
      startedAt: stepRuns.startedAt,
      completedAt: stepRuns.completedAt,
      claimedBy: stepRuns.claimedBy,
      leaseExpiresAt: stepRuns.leaseExpiresAt,
      logs: stepRuns.logs,
      requestSnapshot: stepRuns.requestSnapshot,
      inputData: stepRuns.inputData,
      outputData: stepRuns.outputData,
      executorType: workflowSteps.executorType,
      instructions: workflowSteps.instructions,
      runIf: workflowSteps.runIf,
    })
    .from(stepRuns)
    .leftJoin(workflowSteps, eq(stepRuns.workflowStepId, workflowSteps.id))
    .where(eq(stepRuns.taskId, taskId))
    .orderBy(asc(stepRuns.orderIndex));

  return {
    ...task,
    steps: steps.map((s) => ({
      id: s.id,
      stepKey: s.stepKey,
      stepName: s.stepName,
      orderIndex: s.orderIndex,
      dependsOn: s.dependsOn ?? null,
      runIf: s.runIf ?? null,
      executorType: s.executorType === "agent" ? "agent" : "http",
      instructions: s.instructions ?? "",
      status: s.status,
      attempt: s.attempt,
      httpStatus: s.httpStatus,
      durationMs: s.durationMs,
      payloadPruned: s.payloadPruned,
      startedAt: s.startedAt,
      completedAt: s.completedAt,
      claimedBy: s.claimedBy,
      leaseExpiresAt: s.leaseExpiresAt,
      logs: includePayloads ? s.logs : (s.logs ?? []).slice(-3),
      ...(includePayloads
        ? {
            requestSnapshot: s.requestSnapshot,
            inputData: s.inputData,
            outputData: s.outputData,
          }
        : {}),
    })),
  };
}
