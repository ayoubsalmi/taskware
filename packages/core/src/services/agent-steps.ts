import { and, asc, eq, isNotNull, lt } from "drizzle-orm";
import { getDb, getPool } from "../db/client.js";
import { stepRuns, tasks, workflowSteps, type StepLogEntry } from "../db/schema.js";
import { enqueueBatchDispatch, enqueueStepExecute } from "../queue/boss.js";
import { extractJsonPath, validateAgainstSchema, ValidationError } from "../validation/json-schema.js";
import { rollupBatchStatus } from "./batches.js";
import { notifyTaskEvent } from "./notification-hooks.js";

function logTime(): string {
  return new Date().toISOString().slice(11, 19);
}

export interface ClaimedAgentStep {
  stepRunId: string;
  taskId: string;
  batchId: string | null;
  workflowId: string;
  workflowSlug: string;
  workflowName: string;
  stepKey: string;
  stepName: string;
  instructions: string;
  attempt: number;
  maxRetries: number;
  claimedBy: string;
  leaseExpiresAt: string;
  taskInput: Record<string, unknown>;
  stepInput: unknown;
  prevOutput: unknown;
  upstreamSteps: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  outputExtractPath: string | null;
}

export async function claimNextAgentStep(params: {
  batchId?: string;
  workflow?: string;
  stepKey?: string;
  workerId?: string;
  leaseSeconds?: number;
}): Promise<ClaimedAgentStep | null> {
  const workerId = (params.workerId || "agent-worker").trim() || "agent-worker";
  const leaseSeconds = Math.min(Math.max(10, Math.round(params.leaseSeconds ?? 300)), 3600);

  const conditions = [`sr.status = 'WAITING_AGENT'`, `t.status = 'RUNNING'`];
  const values: unknown[] = [];

  if (params.batchId) {
    values.push(params.batchId);
    conditions.push(`t.batch_id = $${values.length}::uuid`);
  }
  if (params.workflow) {
    values.push(params.workflow);
    conditions.push(`(w.id::text = $${values.length} OR w.slug = $${values.length})`);
  }
  if (params.stepKey) {
    values.push(params.stepKey);
    conditions.push(`sr.step_key = $${values.length}`);
  }

  const pool = getPool();
  const client = await pool.connect();

  let row: {
    id: string;
    task_id: string;
    workflow_step_id: string | null;
    step_key: string;
    step_name: string;
    order_index: number;
    attempt: number;
    input_data: unknown;
    logs: StepLogEntry[] | null;
    batch_id: string | null;
    workflow_id: string;
    task_input_data: Record<string, unknown> | null;
    workflow_slug: string;
    workflow_name: string;
    instructions: string | null;
    max_retries: number | null;
    output_schema: Record<string, unknown> | null;
    output_extract_path: string | null;
  } | null = null;
  let nextAttempt = 1;
  let leaseExpiresAt = new Date();

  try {
    await client.query("BEGIN");
    const selectRes = await client.query(
      `
      SELECT sr.id, sr.task_id, sr.workflow_step_id, sr.step_key, sr.step_name, sr.order_index,
             sr.attempt, sr.input_data, sr.logs,
             t.batch_id, t.workflow_id, t.input_data AS task_input_data,
             w.slug AS workflow_slug, w.name AS workflow_name,
             ws.instructions, ws.max_retries, ws.output_schema, ws.output_extract_path
      FROM step_runs sr
      JOIN tasks t ON t.id = sr.task_id
      JOIN workflows w ON w.id = t.workflow_id
      LEFT JOIN workflow_steps ws ON ws.id = sr.workflow_step_id
      WHERE ${conditions.join(" AND ")}
      ORDER BY t.created_at ASC, sr.order_index ASC
      FOR UPDATE OF sr SKIP LOCKED
      LIMIT 1
      `,
      values
    );

    if (selectRes.rows.length === 0) {
      await client.query("COMMIT");
      return null;
    }

    row = selectRes.rows[0];
    nextAttempt = Number(row!.attempt ?? 0) + 1;
    const updatedLogs: StepLogEntry[] = [
      ...(Array.isArray(row!.logs) ? row!.logs : []),
      {
        timestamp: logTime(),
        level: "INFO",
        message: `Claimed by agent "${workerId}" (attempt ${nextAttempt}, lease ${leaseSeconds}s).`,
      },
    ];

    const updRes = await client.query(
      `
      UPDATE step_runs
      SET status = 'RUNNING',
          attempt = $1,
          claimed_by = $2,
          started_at = COALESCE(started_at, now()),
          lease_expires_at = now() + ($3::int * interval '1 second'),
          logs = $4::jsonb,
          updated_at = now()
      WHERE id = $5
      RETURNING lease_expires_at
      `,
      [nextAttempt, workerId, leaseSeconds, JSON.stringify(updatedLogs), row!.id]
    );
    leaseExpiresAt = new Date(updRes.rows[0].lease_expires_at);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  if (!row) return null;

  const db = getDb();
  const upstreamRows = await db
    .select({
      stepKey: stepRuns.stepKey,
      orderIndex: stepRuns.orderIndex,
      outputData: stepRuns.outputData,
    })
    .from(stepRuns)
    .where(and(eq(stepRuns.taskId, row.task_id), eq(stepRuns.status, "COMPLETED")))
    .orderBy(asc(stepRuns.orderIndex));

  const upstreamSteps: Record<string, unknown> = {};
  let prevOutput: unknown = row.task_input_data ?? {};
  for (const s of upstreamRows) {
    if (s.orderIndex < row.order_index) {
      upstreamSteps[s.stepKey] = s.outputData;
      prevOutput = s.outputData;
    }
  }

  return {
    stepRunId: row.id,
    taskId: row.task_id,
    batchId: row.batch_id,
    workflowId: row.workflow_id,
    workflowSlug: row.workflow_slug,
    workflowName: row.workflow_name,
    stepKey: row.step_key,
    stepName: row.step_name,
    instructions: row.instructions ?? "",
    attempt: nextAttempt,
    maxRetries: row.max_retries ?? 3,
    claimedBy: workerId,
    leaseExpiresAt: leaseExpiresAt.toISOString(),
    taskInput: row.task_input_data ?? {},
    stepInput: row.input_data ?? prevOutput,
    prevOutput,
    upstreamSteps,
    outputSchema: row.output_schema ?? {},
    outputExtractPath: row.output_extract_path ?? null,
  };
}

export async function completeAgentStep(
  stepRunId: string,
  params: { output: unknown; logs?: string[] }
) {
  const db = getDb();
  const [step] = await db.select().from(stepRuns).where(eq(stepRuns.id, stepRunId)).limit(1);
  if (!step) throw new Error(`Step run "${stepRunId}" not found.`);

  if (step.status !== "RUNNING" && step.status !== "WAITING_AGENT") {
    throw new Error(`Step run "${stepRunId}" cannot be completed from status "${step.status}".`);
  }

  const [task] = await db.select().from(tasks).where(eq(tasks.id, step.taskId)).limit(1);
  if (!task) throw new Error(`Task "${step.taskId}" not found.`);
  if (task.status === "CANCELLED") {
    throw new Error(`Task "${task.id}" has been cancelled.`);
  }

  const stepDef = step.workflowStepId
    ? (
        await db
          .select()
          .from(workflowSteps)
          .where(eq(workflowSteps.id, step.workflowStepId))
          .limit(1)
      )[0]
    : undefined;

  const extracted = extractJsonPath(params.output, stepDef?.outputExtractPath ?? null);
  const check = validateAgainstSchema(stepDef?.outputSchema ?? {}, extracted);
  if (!check.valid) {
    throw new ValidationError(
      `Step "${step.stepKey}" output failed contract.outputSchema validation.`,
      check.errors
    );
  }

  const now = new Date();
  const durationMs = step.startedAt ? Math.max(0, now.getTime() - step.startedAt.getTime()) : null;
  const agentLogEntries: StepLogEntry[] = (params.logs ?? []).map((message) => ({
    timestamp: logTime(),
    level: "INFO",
    message,
  }));
  const finalLogs: StepLogEntry[] = [
    ...(step.logs ?? []),
    ...agentLogEntries,
    {
      timestamp: logTime(),
      level: "INFO",
      message: `Completed by agent "${step.claimedBy || "agent"}".`,
    },
  ];

  await db
    .update(stepRuns)
    .set({
      status: "COMPLETED",
      outputData: extracted,
      leaseExpiresAt: null,
      durationMs,
      logs: finalLogs,
      completedAt: now,
      updatedAt: now,
    })
    .where(eq(stepRuns.id, step.id));

  const allSteps = await db
    .select()
    .from(stepRuns)
    .where(eq(stepRuns.taskId, task.id))
    .orderBy(asc(stepRuns.orderIndex));

  const nextStep = allSteps.find((s) => s.orderIndex > step.orderIndex && s.status === "PENDING");
  if (nextStep) {
    await enqueueStepExecute({ stepRunId: nextStep.id, taskId: task.id });
    return {
      stepRunId: step.id,
      taskId: task.id,
      batchId: task.batchId,
      status: "COMPLETED" as const,
      nextStepKey: nextStep.stepKey,
      taskCompleted: false,
    };
  }

  await db
    .update(tasks)
    .set({
      status: "COMPLETED",
      errorSummary: null,
      completedAt: now,
      updatedAt: now,
    })
    .where(eq(tasks.id, task.id));

  if (task.batchId) {
    await rollupBatchStatus(task.batchId);
    await enqueueBatchDispatch(task.batchId);
  }
  await notifyTaskEvent(task.id, "task.completed");

  return {
    stepRunId: step.id,
    taskId: task.id,
    batchId: task.batchId,
    status: "COMPLETED" as const,
    nextStepKey: null,
    taskCompleted: true,
  };
}

export async function failAgentStep(
  stepRunId: string,
  params: { error: string; retryable?: boolean; logs?: string[] }
) {
  const db = getDb();
  const [step] = await db.select().from(stepRuns).where(eq(stepRuns.id, stepRunId)).limit(1);
  if (!step) throw new Error(`Step run "${stepRunId}" not found.`);

  if (step.status !== "RUNNING" && step.status !== "WAITING_AGENT") {
    throw new Error(`Step run "${stepRunId}" cannot be failed from status "${step.status}".`);
  }

  const [task] = await db.select().from(tasks).where(eq(tasks.id, step.taskId)).limit(1);
  if (!task) throw new Error(`Task "${step.taskId}" not found.`);

  const stepDef = step.workflowStepId
    ? (
        await db
          .select()
          .from(workflowSteps)
          .where(eq(workflowSteps.id, step.workflowStepId))
          .limit(1)
      )[0]
    : undefined;

  const maxRetries = stepDef?.maxRetries ?? 3;
  const canRequeue = Boolean(params.retryable) && step.attempt <= maxRetries;
  const now = new Date();
  const agentLogEntries: StepLogEntry[] = (params.logs ?? []).map((message) => ({
    timestamp: logTime(),
    level: "INFO",
    message,
  }));

  if (canRequeue) {
    const logs: StepLogEntry[] = [
      ...(step.logs ?? []),
      ...agentLogEntries,
      {
        timestamp: logTime(),
        level: "WARN",
        message: `Agent reported retryable error (${params.error}). Returning step to WAITING_AGENT.`,
      },
    ];
    await db
      .update(stepRuns)
      .set({
        status: "WAITING_AGENT",
        claimedBy: null,
        leaseExpiresAt: null,
        logs,
        updatedAt: now,
      })
      .where(eq(stepRuns.id, step.id));

    return {
      stepRunId: step.id,
      taskId: task.id,
      batchId: task.batchId,
      status: "WAITING_AGENT" as const,
      requeued: true,
    };
  }

  const logs: StepLogEntry[] = [
    ...(step.logs ?? []),
    ...agentLogEntries,
    {
      timestamp: logTime(),
      level: "FATAL",
      message: `Agent step failed permanently: ${params.error}`,
    },
  ];
  await db
    .update(stepRuns)
    .set({
      status: "FAILED",
      leaseExpiresAt: null,
      outputData: { error: params.error },
      logs,
      completedAt: now,
      updatedAt: now,
    })
    .where(eq(stepRuns.id, step.id));

  await db
    .update(tasks)
    .set({
      status: "FAILED",
      errorSummary: `[${step.stepKey}] ${params.error}`,
      completedAt: now,
      updatedAt: now,
    })
    .where(eq(tasks.id, task.id));

  if (task.batchId) {
    await rollupBatchStatus(task.batchId);
    await enqueueBatchDispatch(task.batchId);
  }
  await notifyTaskEvent(task.id, "task.failed", { stepKey: step.stepKey, stepRunId: step.id });

  return {
    stepRunId: step.id,
    taskId: task.id,
    batchId: task.batchId,
    status: "FAILED" as const,
    requeued: false,
  };
}

export async function reclaimExpiredAgentLeases(): Promise<{
  reclaimed: number;
  failed: number;
}> {
  const db = getDb();
  const now = new Date();
  const expired = await db
    .select()
    .from(stepRuns)
    .where(
      and(
        eq(stepRuns.status, "RUNNING"),
        isNotNull(stepRuns.leaseExpiresAt),
        lt(stepRuns.leaseExpiresAt, now)
      )
    );

  let reclaimed = 0;
  let failed = 0;

  for (const step of expired) {
    const [task] = await db.select().from(tasks).where(eq(tasks.id, step.taskId)).limit(1);
    if (!task || task.status === "CANCELLED") {
      await db
        .update(stepRuns)
        .set({ status: "CANCELLED", leaseExpiresAt: null, updatedAt: now })
        .where(eq(stepRuns.id, step.id));
      continue;
    }

    const stepDef = step.workflowStepId
      ? (
          await db
            .select()
            .from(workflowSteps)
            .where(eq(workflowSteps.id, step.workflowStepId))
            .limit(1)
        )[0]
      : undefined;

    const maxRetries = stepDef?.maxRetries ?? 3;
    if (step.attempt <= maxRetries) {
      const logs: StepLogEntry[] = [
        ...(step.logs ?? []),
        {
          timestamp: logTime(),
          level: "WARN",
          message: `Agent lease expired for "${step.claimedBy || "unknown"}". Reclaimed back to WAITING_AGENT.`,
        },
      ];
      await db
        .update(stepRuns)
        .set({
          status: "WAITING_AGENT",
          claimedBy: null,
          leaseExpiresAt: null,
          logs,
          updatedAt: now,
        })
        .where(eq(stepRuns.id, step.id));
      reclaimed++;
    } else {
      const errorMsg = "Agent lease expired and max retries exhausted.";
      const logs: StepLogEntry[] = [
        ...(step.logs ?? []),
        {
          timestamp: logTime(),
          level: "FATAL",
          message: errorMsg,
        },
      ];
      await db
        .update(stepRuns)
        .set({
          status: "FAILED",
          leaseExpiresAt: null,
          outputData: { error: errorMsg },
          logs,
          completedAt: now,
          updatedAt: now,
        })
        .where(eq(stepRuns.id, step.id));

      await db
        .update(tasks)
        .set({
          status: "FAILED",
          errorSummary: `[${step.stepKey}] ${errorMsg}`,
          completedAt: now,
          updatedAt: now,
        })
        .where(eq(tasks.id, task.id));

      if (task.batchId) {
        await rollupBatchStatus(task.batchId);
        await enqueueBatchDispatch(task.batchId);
      }
      await notifyTaskEvent(task.id, "task.failed", { stepKey: step.stepKey, stepRunId: step.id });
      failed++;
    }
  }

  return { reclaimed, failed };
}
