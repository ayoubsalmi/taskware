import { and, asc, eq } from "drizzle-orm";
import {
  enqueueBatchDispatch,
  enqueueStepExecute,
  evaluateCondition,
  executeHttpStep,
  extractJsonPath,
  getDb,
  getDecryptedSecretsMap,
  notifyTaskEvent,
  publishLiveEvent,
  redactSecrets,
  resolveStepRequest,
  resolveTemplate,
  rollupBatchStatus,
  scheduleReadySteps,
  StepHttpError,
  stepRuns,
  tasks,
  validateAgainstSchema,
  workflowSteps,
  type MapperContext,
  type StepExecuteJob,
  type StepLogEntry,
} from "@taskware/core";
import { registerTaskController, unregisterTaskController } from "../cancel-bus.js";

function logTime(): string {
  return new Date().toISOString().slice(11, 19);
}

export async function handleExecuteStep(job: StepExecuteJob): Promise<void> {
  const db = getDb();

  const [claimed] = await db
    .update(stepRuns)
    .set({ status: "RUNNING", startedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(stepRuns.id, job.stepRunId), eq(stepRuns.status, "PENDING")))
    .returning();

  if (!claimed) return;

  const [task] = await db.select().from(tasks).where(eq(tasks.id, claimed.taskId)).limit(1);
  if (!task) return;
  if (task.status === "CANCELLED") {
    await db
      .update(stepRuns)
      .set({ status: "CANCELLED", leaseExpiresAt: null, updatedAt: new Date() })
      .where(eq(stepRuns.id, claimed.id));
    return;
  }

  const allSteps = await db
    .select()
    .from(stepRuns)
    .where(eq(stepRuns.taskId, task.id))
    .orderBy(asc(stepRuns.orderIndex));

  const stepDef = claimed.workflowStepId
    ? (
        await db
          .select()
          .from(workflowSteps)
          .where(eq(workflowSteps.id, claimed.workflowStepId))
          .limit(1)
      )[0]
    : undefined;

  if (!stepDef) {
    const errLogs: StepLogEntry[] = [
      ...(claimed.logs ?? []),
      { timestamp: logTime(), level: "FATAL", message: "Associated workflow step definition no longer exists." },
    ];
    await db
      .update(stepRuns)
      .set({ status: "FAILED", logs: errLogs, completedAt: new Date(), updatedAt: new Date() })
      .where(eq(stepRuns.id, claimed.id));
    await db
      .update(tasks)
      .set({
        status: "FAILED",
        errorSummary: "Missing workflow step definition.",
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(tasks.id, task.id));
    if (task.batchId) {
      await rollupBatchStatus(task.batchId);
      await enqueueBatchDispatch(task.batchId);
    }
    return;
  }

  const stepsContext: MapperContext["steps"] = {};
  let linearPrevOutput: unknown = task.inputData ?? {};
  for (const s of allSteps) {
    if (s.status === "COMPLETED") {
      stepsContext[s.stepKey] = { output: s.outputData, httpStatus: s.httpStatus };
      if (s.orderIndex < claimed.orderIndex) {
        linearPrevOutput = s.outputData;
      }
    }
  }

  let prevOutput: unknown = linearPrevOutput;
  if (Array.isArray(claimed.dependsOn)) {
    if (claimed.dependsOn.length === 0) {
      prevOutput = task.inputData ?? {};
    } else if (claimed.dependsOn.length === 1) {
      prevOutput = stepsContext[claimed.dependsOn[0]]?.output ?? task.inputData ?? {};
    } else {
      prevOutput = Object.fromEntries(
        claimed.dependsOn.map((k) => [k, stepsContext[k]?.output ?? null])
      );
    }
  }

  const secretsMap = await getDecryptedSecretsMap();
  const hasOverride = job.inputOverride !== undefined;
  const effectiveInput =
    hasOverride && job.inputOverride && typeof job.inputOverride === "object"
      ? { ...(task.inputData ?? {}), ...(job.inputOverride as Record<string, unknown>) }
      : (task.inputData ?? {});

  const ctx: MapperContext = {
    input: effectiveInput,
    prev: hasOverride ? job.inputOverride : prevOutput,
    steps: stepsContext,
    secrets: secretsMap,
    meta: {
      taskId: task.id,
      batchId: task.batchId,
      workflowId: task.workflowId,
      attempt: claimed.attempt,
    },
  };

  // Evaluate optional DAG `runIf` condition before running HTTP or pausing WAITING_AGENT
  if (stepDef.runIf && stepDef.runIf.trim()) {
    let shouldRun = false;
    try {
      shouldRun = evaluateCondition(stepDef.runIf, ctx);
    } catch {
      shouldRun = false;
    }
    if (!shouldRun) {
      const skipLogs: StepLogEntry[] = [
        ...(claimed.logs ?? []),
        {
          timestamp: logTime(),
          level: "INFO",
          message: `Condition not met (${stepDef.runIf}) — step SKIPPED.`,
        },
      ];
      await db
        .update(stepRuns)
        .set({
          status: "SKIPPED",
          logs: skipLogs,
          completedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(stepRuns.id, claimed.id));
      await publishLiveEvent({
        type: "task",
        taskId: task.id,
        batchId: task.batchId,
        status: "RUNNING",
      });
      await scheduleReadySteps(task.id);
      return;
    }
  }

  if (stepDef.executorType === "agent") {
    const usedSecrets = new Set<string>();
    const agentInput =
      !hasOverride &&
      stepDef.mappingMode === "template" &&
      stepDef.bodyTemplate !== undefined &&
      stepDef.bodyTemplate !== null
        ? resolveTemplate(stepDef.bodyTemplate, ctx, usedSecrets).value
        : hasOverride
          ? job.inputOverride
          : prevOutput;

    const waitLogs: StepLogEntry[] = [
      ...(claimed.logs ?? []),
      {
        timestamp: logTime(),
        level: "INFO",
        message: `Step "${claimed.stepName}" is WAITING_AGENT. Claim via MCP claim_next_step or POST /api/v1/agent/claim.`,
      },
    ];

    await db
      .update(stepRuns)
      .set({
        status: "WAITING_AGENT",
        startedAt: null,
        claimedBy: null,
        leaseExpiresAt: null,
        inputData: redactSecrets(agentInput ?? null, usedSecrets),
        requestSnapshot: {
          executorType: "agent",
          instructions: stepDef.instructions ?? "",
        },
        logs: waitLogs,
        updatedAt: new Date(),
      })
      .where(eq(stepRuns.id, claimed.id));
    await notifyTaskEvent(task.id, "task.waiting_agent", {
      stepKey: claimed.stepKey,
      stepRunId: claimed.id,
    });
    await publishLiveEvent({
      type: "task",
      taskId: task.id,
      batchId: task.batchId,
      status: "RUNNING",
    });
    return;
  }

  const attempt = claimed.attempt + 1;
  ctx.meta.attempt = attempt;
  await db
    .update(stepRuns)
    .set({ attempt, updatedAt: new Date() })
    .where(eq(stepRuns.id, claimed.id));

  const resolved = resolveStepRequest(
    {
      method: stepDef.method,
      urlTemplate: stepDef.urlTemplate,
      queryTemplate: stepDef.queryTemplate ?? {},
      headersTemplate: stepDef.headersTemplate,
      mappingMode: stepDef.mappingMode,
      bodyTemplate: stepDef.bodyTemplate,
    },
    ctx
  );

  const effectiveBody =
    hasOverride && stepDef.mappingMode === "passthrough" ? job.inputOverride : resolved.body;

  const logs: StepLogEntry[] = [
    ...(claimed.logs ?? []),
    {
      timestamp: logTime(),
      level: "INFO",
      message: `Executing step "${claimed.stepName}" (attempt ${attempt}/${stepDef.maxRetries + 1})`,
    },
  ];

  await db
    .update(stepRuns)
    .set({
      inputData: redactSecrets(effectiveBody ?? null, resolved.usedSecrets),
      requestSnapshot: resolved.redactedSnapshot,
      logs,
      updatedAt: new Date(),
    })
    .where(eq(stepRuns.id, claimed.id));

  const controller = registerTaskController(task.id);

  try {
    const result = await executeHttpStep({
      url: resolved.url,
      method: resolved.method,
      headers: resolved.headers,
      body: effectiveBody,
      timeoutSeconds: stepDef.timeoutSeconds,
      retryOnStatuses: stepDef.retryOnStatuses,
      usedSecrets: resolved.usedSecrets,
      cancelSignal: controller.signal,
    });

    const extractedOutput = extractJsonPath(result.outputData, stepDef.outputExtractPath);
    const outputCheck = validateAgainstSchema(stepDef.outputSchema, extractedOutput);
    if (!outputCheck.valid) {
      throw new StepHttpError(
        `Output failed contract.outputSchema validation: ${outputCheck.errors.map((e) => `${e.path} ${e.message}`).join("; ")}`,
        { statusCode: result.httpStatus, rawResponse: result.outputData, isFatalClientError: true }
      );
    }

    const finalLogs = [...logs, ...result.logs];
    await db
      .update(stepRuns)
      .set({
        status: "COMPLETED",
        httpStatus: result.httpStatus,
        durationMs: result.durationMs,
        outputData: extractedOutput,
        logs: finalLogs,
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(stepRuns.id, claimed.id));

    const [freshTask] = await db
      .select({ status: tasks.status })
      .from(tasks)
      .where(eq(tasks.id, task.id))
      .limit(1);

    if (freshTask?.status === "CANCELLED") return;

    await publishLiveEvent({
      type: "task",
      taskId: task.id,
      batchId: task.batchId,
      status: "RUNNING",
    });
    await scheduleReadySteps(task.id);
  } catch (err: unknown) {
    const stepErr =
      err instanceof StepHttpError
        ? err
        : new StepHttpError(err instanceof Error ? err.message : String(err));

    const canRetry = !stepErr.isFatalClientError && attempt <= stepDef.maxRetries;
    const errorLogs: StepLogEntry[] = [
      ...logs,
      {
        timestamp: logTime(),
        level: canRetry ? "WARN" : "FATAL",
        message: canRetry
          ? `Attempt ${attempt} failed (${stepErr.message}). Retrying in ${stepDef.retryBackoffSec * 2 ** (attempt - 1)}s...`
          : `Step failed permanently: ${stepErr.message}`,
      },
    ];

    if (canRetry) {
      const backoffSeconds = Math.min(300, stepDef.retryBackoffSec * 2 ** (attempt - 1));
      await db
        .update(stepRuns)
        .set({
          status: "PENDING",
          httpStatus: stepErr.statusCode,
          outputData: stepErr.rawResponse,
          logs: errorLogs,
          updatedAt: new Date(),
        })
        .where(eq(stepRuns.id, claimed.id));

      await enqueueStepExecute(
        {
          stepRunId: claimed.id,
          taskId: task.id,
          ...(hasOverride ? { inputOverride: job.inputOverride } : {}),
        },
        { startAfterSeconds: backoffSeconds }
      );
    } else {
      await db
        .update(stepRuns)
        .set({
          status: "FAILED",
          httpStatus: stepErr.statusCode,
          outputData: stepErr.rawResponse ?? { error: stepErr.message },
          logs: errorLogs,
          completedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(stepRuns.id, claimed.id));

      await db
        .update(tasks)
        .set({
          status: "FAILED",
          errorSummary: `[${claimed.stepKey}] ${stepErr.message}`,
          completedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(tasks.id, task.id));

      if (task.batchId) {
        await rollupBatchStatus(task.batchId);
        await enqueueBatchDispatch(task.batchId);
      }
      await notifyTaskEvent(task.id, "task.failed", {
        stepKey: claimed.stepKey,
        stepRunId: claimed.id,
      });
      await publishLiveEvent({
        type: "task",
        taskId: task.id,
        batchId: task.batchId,
        status: "FAILED",
      });
    }
  } finally {
    unregisterTaskController(task.id);
  }
}
