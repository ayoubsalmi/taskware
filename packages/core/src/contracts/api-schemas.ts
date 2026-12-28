import { z } from "zod";
import type { workflowSteps } from "../db/schema.js";
import { INTEGRATION_TYPES, TASKWARE_EVENT_TYPES } from "../integrations/types.js";

export const notificationBindingSchema = z.object({
  integrationId: z.string().uuid(),
  events: z.array(z.enum(TASKWARE_EVENT_TYPES)).min(1),
});

export const createIntegrationBodySchema = z.object({
  name: z.string().min(1).max(120),
  type: z.enum(INTEGRATION_TYPES),
  config: z.record(z.unknown()),
  defaultEvents: z
    .array(z.enum(TASKWARE_EVENT_TYPES))
    .optional()
    .default(["batch.completed", "batch.failed", "task.failed"]),
  isActive: z.boolean().optional().default(true),
});

export const updateIntegrationBodySchema = createIntegrationBodySchema.partial();

export const DEFAULT_RETRY_ON_STATUSES = [408, 429, 500, 502, 503, 504];

export const actionRequestSchema = z.object({
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).default("POST"),
  url: z.string().default(""),
  query: z.record(z.string()).default({}),
  headers: z.record(z.string()).default({}),
  bodyMode: z.enum(["passthrough", "template"]).default("passthrough"),
  body: z.unknown().optional(),
});

export const actionRetryPolicySchema = z.object({
  maxRetries: z.number().int().min(0).max(10).default(3),
  backoffSeconds: z.number().int().min(1).max(300).default(15),
  retryOnStatuses: z.array(z.number().int().min(100).max(599)).default(DEFAULT_RETRY_ON_STATUSES),
});

export const actionContractSchema = z.object({
  inputSchema: z.record(z.unknown()).default({}),
  outputSchema: z.record(z.unknown()).default({}),
  outputExtractPath: z.string().nullable().optional(),
});

export const structuredStepSchema = z
  .object({
    id: z.string().uuid().optional(),
    stepKey: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[a-zA-Z0-9_-]+$/, "stepKey must contain only letters, numbers, - and _"),
    name: z.string().min(1).max(160),
    orderIndex: z.number().int().min(1).optional(),
    dependsOn: z.array(z.string().min(1)).nullable().optional().default(null),
    runIf: z.string().max(500).nullable().optional().default(null),
    executorType: z.enum(["http", "agent"]).default("http"),
    instructions: z.string().default(""),
    request: actionRequestSchema.default({
      method: "POST",
      url: "",
      query: {},
      headers: {},
      bodyMode: "passthrough",
    }),
    retryPolicy: actionRetryPolicySchema.default({
      maxRetries: 3,
      backoffSeconds: 15,
      retryOnStatuses: DEFAULT_RETRY_ON_STATUSES,
    }),
    timeoutSeconds: z.number().int().min(1).max(600).default(60),
    isActive: z.boolean().default(true),
    iconType: z.string().default("custom"),
    contract: actionContractSchema.default({
      inputSchema: {},
      outputSchema: {},
      outputExtractPath: null,
    }),
  })
  .superRefine((step, ctx) => {
    if (step.executorType === "http" && !step.request.url.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["request", "url"],
        message: "HTTP step requires a non-empty request.url",
      });
    }
  });

/**
 * Accepts EITHER the canonical structured Action shape (`request`, `retryPolicy`, `contract`)
 * OR the flat v1.0 shape (`method`, `urlTemplate`, `maxRetries`, etc.), normalizing to structured.
 */
export const flexibleStepInputSchema = z.preprocess((raw) => {
  if (!raw || typeof raw !== "object") return raw;
  const obj = raw as Record<string, unknown>;
  if (obj.request && typeof obj.request === "object") {
    return obj;
  }
  return {
    id: obj.id,
    stepKey: obj.stepKey,
    name: obj.name,
    orderIndex: obj.orderIndex,
    dependsOn: obj.dependsOn ?? null,
    runIf: obj.runIf ?? null,
    executorType: obj.executorType ?? "http",
    instructions: obj.instructions ?? "",
    request: {
      method: obj.method ?? "POST",
      url: obj.urlTemplate ?? obj.url ?? "",
      query: obj.queryTemplate ?? obj.query ?? {},
      headers: obj.headersTemplate ?? obj.headers ?? {},
      bodyMode: obj.mappingMode ?? obj.bodyMode ?? "passthrough",
      body: obj.bodyTemplate ?? obj.body ?? null,
    },
    retryPolicy: {
      maxRetries: obj.maxRetries ?? 3,
      backoffSeconds: obj.retryBackoffSec ?? obj.backoffSeconds ?? 15,
      retryOnStatuses: obj.retryOnStatuses ?? DEFAULT_RETRY_ON_STATUSES,
    },
    timeoutSeconds: obj.timeoutSeconds ?? 60,
    isActive: obj.isActive ?? true,
    iconType: obj.iconType ?? "custom",
    contract: {
      inputSchema: obj.inputSchema ?? {},
      outputSchema: obj.outputSchema ?? {},
      outputExtractPath: obj.outputExtractPath ?? null,
    },
  };
}, structuredStepSchema);

export type StructuredStep = z.infer<typeof structuredStepSchema>;

export function toStructuredStep(row: typeof workflowSteps.$inferSelect): StructuredStep {
  return {
    id: row.id,
    stepKey: row.stepKey,
    name: row.name,
    orderIndex: row.orderIndex,
    dependsOn: row.dependsOn ?? null,
    runIf: row.runIf ?? null,
    executorType: row.executorType === "agent" ? "agent" : "http",
    instructions: row.instructions ?? "",
    request: {
      method: (row.method as StructuredStep["request"]["method"]) || "POST",
      url: row.urlTemplate,
      query: row.queryTemplate ?? {},
      headers: row.headersTemplate ?? {},
      bodyMode: row.mappingMode === "template" ? "template" : "passthrough",
      body: row.bodyTemplate ?? null,
    },
    retryPolicy: {
      maxRetries: row.maxRetries,
      backoffSeconds: row.retryBackoffSec,
      retryOnStatuses: row.retryOnStatuses?.length ? row.retryOnStatuses : DEFAULT_RETRY_ON_STATUSES,
    },
    timeoutSeconds: row.timeoutSeconds,
    isActive: row.isActive,
    iconType: row.iconType,
    contract: {
      inputSchema: row.inputSchema ?? {},
      outputSchema: row.outputSchema ?? {},
      outputExtractPath: row.outputExtractPath ?? null,
    },
  };
}

// REST API Body Schemas
export const createWorkflowBodySchema = z.object({
  slug: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9-]+$/, "slug must be lowercase alphanumeric with hyphens"),
  name: z.string().min(1).max(160),
  description: z.string().default(""),
  inputSchema: z.record(z.unknown()).default({}),
  defaultNotifications: z.array(notificationBindingSchema).optional(),
  isActive: z.boolean().default(true),
  steps: z.array(flexibleStepInputSchema).default([]),
});

export const updateWorkflowBodySchema = createWorkflowBodySchema.partial();

export const runWorkflowBodySchema = z.object({
  input: z.record(z.unknown()),
  autoResume: z.boolean().optional().default(false),
  waitForResult: z.boolean().optional().default(false),
  waitTimeoutSec: z.number().int().min(1).max(120).optional().default(60),
  notifications: z.array(notificationBindingSchema).optional(),
});

export const createBatchBodySchema = z.object({
  workflow: z.string().min(1).describe("Workflow UUID or slug"),
  name: z.string().min(1).max(200),
  inputs: z
    .array(z.record(z.unknown()))
    .min(1, "inputs must be a non-empty JSON array of objects")
    .max(1000, "Maximum 1000 items per batch"),
  concurrency: z.number().int().min(1).max(50).optional().default(3),
  notifications: z.array(notificationBindingSchema).optional(),
});

export const createTaskBodySchema = z.object({
  workflow: z.string().min(1).describe("Workflow UUID or slug"),
  input: z.record(z.unknown()),
  autoResume: z.boolean().optional().default(false),
  notifications: z.array(notificationBindingSchema).optional(),
});

export const retryStepBodySchema = z.object({
  inputOverride: z.record(z.unknown()).optional(),
});

export const claimStepBodySchema = z.object({
  batchId: z.string().uuid().optional(),
  workflow: z.string().min(1).optional(),
  stepKey: z.string().min(1).optional(),
  workerId: z.string().min(1).max(120).optional().default("agent-worker"),
  leaseSeconds: z.number().int().min(10).max(3600).optional().default(300),
});

export const completeStepBodySchema = z.object({
  output: z.unknown(),
  logs: z.array(z.string()).max(100).optional(),
});

export const failStepBodySchema = z.object({
  error: z.string().min(1).max(2000),
  retryable: z.boolean().optional().default(false),
  logs: z.array(z.string()).max(100).optional(),
});

export const testStepBodySchema = z.object({
  step: flexibleStepInputSchema,
  sampleInput: z.record(z.unknown()).default({}),
  samplePrev: z.unknown().optional(),
  sampleSteps: z.record(z.unknown()).default({}),
  executeLive: z.boolean().optional().default(false),
});

export const createScheduleBodySchema = z.object({
  workflow: z.string().min(1),
  batchId: z.string().uuid().optional(),
  name: z.string().min(1).max(200),
  cronExpression: z.string().min(1),
  inputs: z.array(z.record(z.unknown())).max(1000, "Maximum 1000 items per batch").optional(),
  concurrency: z.number().int().min(1).max(50).optional().default(3),
  isActive: z.boolean().optional().default(true),
  notifications: z.array(notificationBindingSchema).optional(),
});

export const toggleScheduleBodySchema = z.object({
  isActive: z.boolean(),
});

export const upsertSecretBodySchema = z.object({
  name: z.string().min(1).max(120),
  value: z.string().min(1),
  description: z.string().optional(),
});

export const createApiKeyBodySchema = z.object({
  name: z.string().min(1).max(120),
  scopes: z.array(z.enum(["run", "mcp", "admin"])).min(1).optional().default(["run", "mcp"]),
});

export const loginBodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const updateProfileBodySchema = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  email: z.string().trim().email().max(160).optional(),
});

export const changePasswordBodySchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z
    .string()
    .min(12, "New password must be at least 12 characters.")
    .max(128),
});

export const importWorkflowYamlBodySchema = z.object({
  yaml: z.string().min(1).max(200_000),
  upsert: z.boolean().optional().default(true),
});
