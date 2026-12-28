import {
  pgTable,
  uuid,
  text,
  boolean,
  integer,
  jsonb,
  timestamp,
  unique,
  index,
} from "drizzle-orm/pg-core";

export type NotificationBindingRow = {
  integrationId: string;
  events: string[];
};

export const workflows = pgTable("workflows", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  inputSchema: jsonb("input_schema").$type<Record<string, unknown>>().notNull().default({}),
  defaultNotifications: jsonb("default_notifications")
    .$type<NotificationBindingRow[]>()
    .notNull()
    .default([]),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const workflowSteps = pgTable(
  "workflow_steps",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workflowId: uuid("workflow_id")
      .notNull()
      .references(() => workflows.id, { onDelete: "cascade" }),
    stepKey: text("step_key").notNull(),
    name: text("name").notNull(),
    orderIndex: integer("order_index").notNull(),
    dependsOn: text("depends_on").array(),
    runIf: text("run_if"),
    executorType: text("executor_type").notNull().default("http"),
    instructions: text("instructions").notNull().default(""),
    method: text("method").notNull().default("POST"),
    urlTemplate: text("url_template").notNull().default(""),
    queryTemplate: jsonb("query_template").$type<Record<string, string>>().notNull().default({}),
    headersTemplate: jsonb("headers_template").$type<Record<string, string>>().notNull().default({}),
    mappingMode: text("mapping_mode").notNull().default("passthrough"),
    bodyTemplate: jsonb("body_template").$type<unknown>(),
    timeoutSeconds: integer("timeout_seconds").notNull().default(60),
    maxRetries: integer("max_retries").notNull().default(3),
    retryBackoffSec: integer("retry_backoff_sec").notNull().default(15),
    retryOnStatuses: integer("retry_on_statuses")
      .array()
      .notNull()
      .default([408, 429, 500, 502, 503, 504]),
    inputSchema: jsonb("input_schema").$type<Record<string, unknown>>().notNull().default({}),
    outputSchema: jsonb("output_schema").$type<Record<string, unknown>>().notNull().default({}),
    outputExtractPath: text("output_extract_path"),
    isActive: boolean("is_active").notNull().default(true),
    iconType: text("icon_type").notNull().default("custom"),
  },
  (table) => [
    unique("workflow_steps_workflow_id_step_key_key").on(table.workflowId, table.stepKey),
    index("idx_steps_workflow").on(table.workflowId, table.orderIndex),
  ]
);

export const secrets = pgTable("secrets", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull().unique(),
  encryptedValue: text("encrypted_value").notNull(),
  description: text("description").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const batches = pgTable(
  "batches",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workflowId: uuid("workflow_id")
      .notNull()
      .references(() => workflows.id, { onDelete: "cascade" }),
    parentBatchId: uuid("parent_batch_id"),
    name: text("name").notNull(),
    triggerSource: text("trigger_source").notNull().default("UI"),
    isTemplate: boolean("is_template").notNull().default(false),
    concurrency: integer("concurrency").notNull().default(3),
    inputsRaw: jsonb("inputs_raw").$type<Record<string, unknown>[]>().notNull().default([]),
    notifications: jsonb("notifications").$type<NotificationBindingRow[]>().notNull().default([]),
    status: text("status").notNull().default("PENDING"),
    totalTasks: integer("total_tasks").notNull().default(0),
    completedTasks: integer("completed_tasks").notNull().default(0),
    failedTasks: integer("failed_tasks").notNull().default(0),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_batches_parent").on(table.parentBatchId, table.createdAt)]
);

export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workflowId: uuid("workflow_id")
      .notNull()
      .references(() => workflows.id, { onDelete: "cascade" }),
    batchId: uuid("batch_id").references(() => batches.id, { onDelete: "cascade" }),
    triggerSource: text("trigger_source").notNull().default("UI"),
    inputData: jsonb("input_data").$type<Record<string, unknown>>().notNull().default({}),
    inputFingerprint: text("input_fingerprint").notNull(),
    notifications: jsonb("notifications").$type<NotificationBindingRow[]>().notNull().default([]),
    status: text("status").notNull().default("PENDING"),
    errorSummary: text("error_summary"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_tasks_batch").on(table.batchId, table.status),
    index("idx_tasks_resume").on(
      table.workflowId,
      table.inputFingerprint,
      table.status,
      table.createdAt
    ),
  ]
);

export type StepLogEntry = {
  timestamp: string;
  level: "INFO" | "WARN" | "ERROR" | "FATAL";
  message: string;
};

export const stepRuns = pgTable(
  "step_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    workflowStepId: uuid("workflow_step_id").references(() => workflowSteps.id, {
      onDelete: "set null",
    }),
    stepKey: text("step_key").notNull(),
    stepName: text("step_name").notNull(),
    orderIndex: integer("order_index").notNull(),
    dependsOn: text("depends_on").array(),
    status: text("status").notNull().default("PENDING"),
    attempt: integer("attempt").notNull().default(0),
    httpStatus: integer("http_status"),
    requestSnapshot: jsonb("request_snapshot").$type<Record<string, unknown> | null>(),
    inputData: jsonb("input_data").$type<unknown>(),
    outputData: jsonb("output_data").$type<unknown>(),
    payloadPruned: boolean("payload_pruned").notNull().default(false),
    logs: jsonb("logs").$type<StepLogEntry[]>().notNull().default([]),
    durationMs: integer("duration_ms"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    claimedBy: text("claimed_by"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_step_runs_task").on(table.taskId, table.orderIndex),
    index("idx_step_runs_waiting_agent").on(table.status, table.leaseExpiresAt),
  ]
);

export const schedules = pgTable("schedules", {
  id: uuid("id").defaultRandom().primaryKey(),
  workflowId: uuid("workflow_id")
    .notNull()
    .references(() => workflows.id, { onDelete: "cascade" }),
  batchId: uuid("batch_id")
    .notNull()
    .references(() => batches.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  cronExpression: text("cron_expression").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  nextRunAt: timestamp("next_run_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const apiKeys = pgTable("api_keys", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  keyPrefix: text("key_prefix").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  scopes: text("scopes").array().notNull().default(["run", "mcp"]),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const integrations = pgTable("integrations", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  type: text("type").notNull(),
  configEncrypted: text("config_encrypted").notNull(),
  configMeta: jsonb("config_meta").$type<Record<string, unknown>>().notNull().default({}),
  defaultEvents: text("default_events")
    .array()
    .notNull()
    .default(["batch.completed", "batch.failed", "task.failed"]),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const integrationDeliveries = pgTable(
  "integration_deliveries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    integrationId: uuid("integration_id")
      .notNull()
      .references(() => integrations.id, { onDelete: "cascade" }),
    eventType: text("event_type").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    status: text("status").notNull().default("PENDING"),
    attempt: integer("attempt").notNull().default(0),
    httpStatus: integer("http_status"),
    errorMessage: text("error_message"),
    durationMs: integer("duration_ms"),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_deliveries_integration").on(table.integrationId, table.createdAt),
    index("idx_deliveries_entity").on(table.entityType, table.entityId),
  ]
);

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  displayName: text("display_name").notNull().default("Admin"),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull().default("admin"),
  tokenVersion: integer("token_version").notNull().default(1),
  passwordChangedAt: timestamp("password_changed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
