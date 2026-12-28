import { asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client.js";
import { workflows, workflowSteps } from "../db/schema.js";
import {
  createWorkflowBodySchema,
  flexibleStepInputSchema,
  toStructuredStep,
  updateWorkflowBodySchema,
  type StructuredStep,
} from "../contracts/api-schemas.js";
import { redactSecrets } from "../crypto/secrets.js";
import { validateWorkflowDag } from "../dag/graph.js";
import { executeHttpStep, StepHttpError } from "../executor/http-step.js";
import { resolveStepRequest, resolveTemplate, type MapperContext } from "../mapper/resolver.js";
import { extractJsonPath, validateAgainstSchema } from "../validation/json-schema.js";
import { parseWorkflowYaml } from "../workflows/yaml.js";
import { getDecryptedSecretsMap } from "./secrets.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const stepInputSchema = flexibleStepInputSchema;
export const workflowInputSchema = createWorkflowBodySchema;

export type StepInput = StructuredStep;
export type WorkflowInput = z.input<typeof createWorkflowBodySchema>;

function toDbStepRow(workflowId: string, s: StructuredStep, idx: number) {
  return {
    workflowId,
    stepKey: s.stepKey,
    name: s.name,
    orderIndex: s.orderIndex ?? idx + 1,
    dependsOn: s.dependsOn ?? null,
    runIf: s.runIf ?? null,
    executorType: s.executorType,
    instructions: s.instructions ?? "",
    method: s.request.method,
    urlTemplate: s.request.url,
    queryTemplate: s.request.query ?? {},
    headersTemplate: s.request.headers ?? {},
    mappingMode: s.request.bodyMode,
    bodyTemplate: s.request.body ?? null,
    timeoutSeconds: s.timeoutSeconds,
    maxRetries: s.retryPolicy.maxRetries,
    retryBackoffSec: s.retryPolicy.backoffSeconds,
    retryOnStatuses: s.retryPolicy.retryOnStatuses,
    inputSchema: s.contract.inputSchema ?? {},
    outputSchema: s.contract.outputSchema ?? {},
    outputExtractPath: s.contract.outputExtractPath ?? null,
    isActive: s.isActive,
    iconType: s.iconType,
  };
}

export async function listWorkflows(options?: { activeOnly?: boolean }) {
  const db = getDb();
  const wfRows = options?.activeOnly
    ? await db
        .select()
        .from(workflows)
        .where(eq(workflows.isActive, true))
        .orderBy(desc(workflows.createdAt))
    : await db.select().from(workflows).orderBy(desc(workflows.createdAt));

  const allSteps = await db
    .select()
    .from(workflowSteps)
    .orderBy(asc(workflowSteps.orderIndex));

  const stepsByWf = new Map<string, StructuredStep[]>();
  for (const step of allSteps) {
    const list = stepsByWf.get(step.workflowId) ?? [];
    list.push(toStructuredStep(step));
    stepsByWf.set(step.workflowId, list);
  }

  return wfRows.map((wf) => ({
    ...wf,
    stepCount: stepsByWf.get(wf.id)?.length ?? 0,
    steps: stepsByWf.get(wf.id) ?? [],
  }));
}

export async function getWorkflow(idOrSlug: string) {
  const db = getDb();
  const [wf] = await db
    .select()
    .from(workflows)
    .where(UUID_RE.test(idOrSlug) ? eq(workflows.id, idOrSlug) : eq(workflows.slug, idOrSlug))
    .limit(1);

  if (!wf) return null;

  const steps = await db
    .select()
    .from(workflowSteps)
    .where(eq(workflowSteps.workflowId, wf.id))
    .orderBy(asc(workflowSteps.orderIndex));

  return {
    ...wf,
    stepCount: steps.length,
    steps: steps.map(toStructuredStep),
  };
}

export async function createWorkflow(rawInput: WorkflowInput) {
  const input = createWorkflowBodySchema.parse(rawInput);
  validateWorkflowDag(input.steps);
  const db = getDb();

  return db.transaction(async (tx) => {
    const [wf] = await tx
      .insert(workflows)
      .values({
        slug: input.slug,
        name: input.name,
        description: input.description,
        inputSchema: input.inputSchema,
        defaultNotifications: input.defaultNotifications ?? [],
        isActive: input.isActive,
      })
      .returning();

    let createdSteps: (typeof workflowSteps.$inferSelect)[] = [];
    if (input.steps.length > 0) {
      createdSteps = await tx
        .insert(workflowSteps)
        .values(input.steps.map((s, idx) => toDbStepRow(wf.id, s, idx)))
        .returning();
    }

    createdSteps.sort((a, b) => a.orderIndex - b.orderIndex);
    return {
      ...wf,
      stepCount: createdSteps.length,
      steps: createdSteps.map(toStructuredStep),
    };
  });
}

export async function updateWorkflow(
  idOrSlug: string,
  rawInput: z.input<typeof updateWorkflowBodySchema>
) {
  const input = updateWorkflowBodySchema.parse(rawInput);
  if (input.steps !== undefined) {
    validateWorkflowDag(input.steps);
  }
  const existing = await getWorkflow(idOrSlug);
  if (!existing) return null;

  const db = getDb();
  return db.transaction(async (tx) => {
    const [wf] = await tx
      .update(workflows)
      .set({
        ...(input.slug !== undefined ? { slug: input.slug } : {}),
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.inputSchema !== undefined ? { inputSchema: input.inputSchema } : {}),
        ...(input.defaultNotifications !== undefined
          ? { defaultNotifications: input.defaultNotifications }
          : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        updatedAt: new Date(),
      })
      .where(eq(workflows.id, existing.id))
      .returning();

    let finalSteps: StructuredStep[] = existing.steps;
    if (input.steps !== undefined) {
      await tx.delete(workflowSteps).where(eq(workflowSteps.workflowId, existing.id));
      if (input.steps.length > 0) {
        const inserted = await tx
          .insert(workflowSteps)
          .values(input.steps.map((s, idx) => toDbStepRow(existing.id, s, idx)))
          .returning();
        inserted.sort((a, b) => a.orderIndex - b.orderIndex);
        finalSteps = inserted.map(toStructuredStep);
      } else {
        finalSteps = [];
      }
    }

    return {
      ...wf,
      stepCount: finalSteps.length,
      steps: finalSteps,
    };
  });
}

export async function deleteWorkflow(idOrSlug: string): Promise<boolean> {
  const existing = await getWorkflow(idOrSlug);
  if (!existing) return false;
  const db = getDb();
  const [deleted] = await db
    .delete(workflows)
    .where(eq(workflows.id, existing.id))
    .returning({ id: workflows.id });
  return Boolean(deleted);
}

export async function importWorkflowFromYaml(
  yamlText: string,
  options?: { upsert?: boolean }
) {
  const parsed = parseWorkflowYaml(yamlText);
  if (options?.upsert ?? true) {
    const existing = await getWorkflow(parsed.slug);
    if (existing) {
      return updateWorkflow(existing.id, parsed);
    }
  }
  return createWorkflow(parsed);
}

export async function exportWorkflowJson(idOrSlug: string) {
  const wf = await getWorkflow(idOrSlug);
  if (!wf) return null;
  return {
    slug: wf.slug,
    name: wf.name,
    description: wf.description,
    inputSchema: wf.inputSchema,
    isActive: wf.isActive,
    steps: wf.steps,
  };
}

export async function testWorkflowStep(input: {
  workflowId: string;
  step: StructuredStep;
  sampleInput?: Record<string, unknown>;
  samplePrev?: unknown;
  sampleSteps?: Record<string, unknown>;
  executeLive?: boolean;
}) {
  const secretsMap = await getDecryptedSecretsMap();
  const stepsCtx: MapperContext["steps"] = {};
  for (const [k, v] of Object.entries(input.sampleSteps ?? {})) {
    stepsCtx[k] = { output: v, httpStatus: 200 };
  }

  const ctx: MapperContext = {
    input: input.sampleInput ?? {},
    prev: input.samplePrev ?? input.sampleInput ?? {},
    steps: stepsCtx,
    secrets: secretsMap,
    meta: {
      taskId: "dry-run",
      batchId: null,
      workflowId: input.workflowId,
      attempt: 1,
    },
  };

  if (input.step.executorType === "agent") {
    const usedSecrets = new Set<string>();
    const agentInput =
      input.step.request.bodyMode === "template" &&
      input.step.request.body !== undefined &&
      input.step.request.body !== null
        ? resolveTemplate(input.step.request.body, ctx, usedSecrets).value
        : ctx.prev;

    return {
      resolvedRequest: {
        executorType: "agent",
        instructions: input.step.instructions ?? "",
        agentInput: redactSecrets(agentInput ?? null, usedSecrets),
      },
      executed: false,
      httpStatus: null as number | null,
      durationMs: null as number | null,
      output: null as unknown,
      extractedOutput: null as unknown,
      schemaValidation: null as ReturnType<typeof validateAgainstSchema> | null,
      logs: [],
      error: null as string | null,
    };
  }

  const resolved = resolveStepRequest(
    {
      method: input.step.request.method,
      urlTemplate: input.step.request.url,
      queryTemplate: input.step.request.query,
      headersTemplate: input.step.request.headers,
      mappingMode: input.step.request.bodyMode,
      bodyTemplate: input.step.request.body,
    },
    ctx
  );

  if (!input.executeLive) {
    return {
      resolvedRequest: resolved.redactedSnapshot,
      executed: false,
      httpStatus: null as number | null,
      durationMs: null as number | null,
      output: null as unknown,
      extractedOutput: null as unknown,
      schemaValidation: null as ReturnType<typeof validateAgainstSchema> | null,
      logs: [],
      error: null as string | null,
    };
  }

  try {
    const result = await executeHttpStep({
      url: resolved.url,
      method: resolved.method,
      headers: resolved.headers,
      body: resolved.body,
      timeoutSeconds: input.step.timeoutSeconds,
      retryOnStatuses: input.step.retryPolicy.retryOnStatuses,
      usedSecrets: resolved.usedSecrets,
    });

    const extracted = extractJsonPath(result.outputData, input.step.contract.outputExtractPath);
    const schemaValidation = validateAgainstSchema(input.step.contract.outputSchema, extracted);

    return {
      resolvedRequest: resolved.redactedSnapshot,
      executed: true,
      httpStatus: result.httpStatus,
      durationMs: result.durationMs,
      output: result.outputData,
      extractedOutput: extracted,
      schemaValidation,
      logs: result.logs,
      error: null as string | null,
    };
  } catch (err) {
    const stepErr =
      err instanceof StepHttpError
        ? err
        : new StepHttpError(err instanceof Error ? err.message : String(err));
    return {
      resolvedRequest: resolved.redactedSnapshot,
      executed: true,
      httpStatus: stepErr.statusCode,
      durationMs: null,
      output: stepErr.rawResponse,
      extractedOutput: null,
      schemaValidation: null,
      logs: [],
      error: stepErr.message,
    };
  }
}
