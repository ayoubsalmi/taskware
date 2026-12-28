import { z } from "zod";

export const INTEGRATION_TYPES = ["slack", "discord", "webhook"] as const;
export type IntegrationType = (typeof INTEGRATION_TYPES)[number];

export const TASKWARE_EVENT_TYPES = [
  "batch.started",
  "batch.completed",
  "batch.failed",
  "batch.cancelled",
  "batch.waiting_agent",
  "task.completed",
  "task.failed",
  "task.cancelled",
  "task.waiting_agent",
] as const;
export type TaskwareEventType = (typeof TASKWARE_EVENT_TYPES)[number];

export interface NotificationBinding {
  integrationId: string;
  events: TaskwareEventType[];
}

export interface TaskwareEvent {
  id: string;
  type: TaskwareEventType;
  occurredAt: string;
  workflow: {
    id: string;
    slug: string;
    name: string;
  };
  batch?: {
    id: string;
    name: string;
    status: string;
    total: number;
    completed: number;
    failed: number;
    avgDurationMs: number | null;
    dashboardUrl: string;
  };
  task?: {
    id: string;
    status: string;
    stepKey?: string;
    stepRunId?: string;
    errorSummary?: string | null;
    dashboardUrl: string;
  };
  failures?: Array<{
    taskId: string;
    stepKey: string | null;
    error: string;
  }>;
}

export interface BuiltIntegrationRequest {
  url: string;
  headers: Record<string, string>;
  body: string;
}

export interface IntegrationAdapter<TConfig = Record<string, unknown>> {
  type: IntegrationType;
  label: string;
  description: string;
  configSchema: z.ZodType<TConfig>;
  extractSafeMeta(config: TConfig): Record<string, unknown>;
  validateDestination(config: TConfig): Promise<void>;
  buildRequest(
    config: TConfig,
    event: TaskwareEvent,
    deliveryId: string
  ): BuiltIntegrationRequest;
}
