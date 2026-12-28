import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const origin = new URL(request.url).origin;

  const spec = {
    openapi: "3.1.0",
    info: {
      title: "Taskware REST API",
      version: "1.0.0",
      description:
        "Structured REST API for Taskware — self-hosted, resumable Batch (Multi-Task) & HTTP pipeline orchestrator with native MCP, OpenClaw, and OpenCode integrations.",
    },
    servers: [{ url: origin, description: "Current Taskware instance" }],
    security: [{ bearerAuth: [] }, { apiKeyAuth: [] }],
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", description: "API key (`tw_live_...`)" },
        apiKeyAuth: { type: "apiKey", in: "header", name: "x-api-key" },
      },
      schemas: {
        ActionStep: {
          type: "object",
          required: ["stepKey", "name"],
          properties: {
            stepKey: { type: "string", example: "enrich" },
            name: { type: "string", example: "Enrich Item" },
            orderIndex: { type: "integer", example: 2 },
            dependsOn: { type: "array", items: { type: "string" }, nullable: true, example: ["fetch"] },
            runIf: { type: "string", nullable: true, example: "{{steps.audit.output.score}} >= 80" },
            executorType: { type: "string", enum: ["http", "agent"], default: "http" },
            instructions: { type: "string", example: "Analyze metadata and return { summary, score }." },
            timeoutSeconds: { type: "integer", default: 60 },
            isActive: { type: "boolean", default: true },
            iconType: { type: "string", example: "ai" },
            request: {
              type: "object",
              required: ["method", "url"],
              properties: {
                method: { type: "string", enum: ["GET", "POST", "PUT", "PATCH", "DELETE"] },
                url: { type: "string", example: "https://api.example.com/v1/enrich" },
                query: { type: "object", additionalProperties: { type: "string" } },
                headers: { type: "object", additionalProperties: { type: "string" } },
                bodyMode: { type: "string", enum: ["passthrough", "template"] },
                body: { type: "object", additionalProperties: true, nullable: true },
              },
            },
            retryPolicy: {
              type: "object",
              properties: {
                maxRetries: { type: "integer", default: 3 },
                backoffSeconds: { type: "integer", default: 15 },
                retryOnStatuses: { type: "array", items: { type: "integer" } },
              },
            },
            contract: {
              type: "object",
              properties: {
                inputSchema: { type: "object" },
                outputSchema: { type: "object" },
                outputExtractPath: { type: "string", nullable: true },
              },
            },
          },
        },
      },
    },
    paths: {
      "/api/v1/workflows": {
        get: { tags: ["Workflows"], summary: "List all workflows", responses: { "200": { description: "OK" } } },
        post: { tags: ["Workflows"], summary: "Create a workflow", responses: { "201": { description: "Created" } } },
      },
      "/api/v1/workflows/{id}": {
        get: { tags: ["Workflows"], summary: "Get workflow by UUID or slug", responses: { "200": { description: "OK" } } },
        put: { tags: ["Workflows"], summary: "Update workflow metadata, inputSchema, and steps", responses: { "200": { description: "OK" } } },
        delete: { tags: ["Workflows"], summary: "Delete a workflow", responses: { "200": { description: "OK" } } },
      },
      "/api/v1/workflows/{id}/run": {
        post: {
          tags: ["Workflows"],
          summary: "Run a single Task (validated against workflow inputSchema)",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["input"],
                  properties: {
                    input: { type: "object", example: { item: "alpha" } },
                    autoResume: { type: "boolean", default: false },
                    waitForResult: { type: "boolean", default: false },
                  },
                },
              },
            },
          },
          responses: { "200": { description: "Completed" }, "202": { description: "Queued" } },
        },
      },
      "/api/v1/workflows/{id}/test-step": {
        post: {
          tags: ["Workflows"],
          summary: "Dry-run or live-test a single Action step against sample JSON",
          responses: { "200": { description: "Resolved request + optional live result & schemaValidation" } },
        },
      },
      "/api/v1/workflows/import-yaml": {
        post: {
          tags: ["Workflows"],
          summary: "Create or update a DAG workflow from YAML",
          responses: { "201": { description: "Imported" } },
        },
      },
      "/api/v1/workflows/{id}/export-yaml": {
        get: {
          tags: ["Workflows"],
          summary: "Export a workflow as YAML",
          responses: { "200": { description: "YAML document" } },
        },
      },
      "/api/v1/events": {
        get: {
          tags: ["Events"],
          summary: "Server-Sent Events (SSE) stream backed by Postgres LISTEN/NOTIFY",
          responses: { "200": { description: "text/event-stream" } },
        },
      },
      "/api/v1/batches": {
        get: { tags: ["Batches (Multi-Task)"], summary: "List all Batches", responses: { "200": { description: "OK" } } },
        post: {
          tags: ["Batches (Multi-Task)"],
          summary: "Launch a JSON-only Multi-Task Batch (validated against inputSchema)",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["workflow", "name", "inputs"],
                  properties: {
                    workflow: { type: "string", example: "demo-enrichment" },
                    name: { type: "string", example: "Demo Batch Run" },
                    concurrency: { type: "integer", default: 3, minimum: 1, maximum: 50 },
                    inputs: {
                      type: "array",
                      items: { type: "object" },
                      example: [{ item: "alpha" }, { item: "beta-flaky" }, { item: "gamma-fail" }],
                    },
                  },
                },
              },
            },
          },
          responses: { "201": { description: "Batch launched" }, "400": { description: "SCHEMA_VALIDATION_ERROR" } },
        },
      },
      "/api/v1/batches/{id}": {
        get: { tags: ["Batches (Multi-Task)"], summary: "Get Batch details and child Tasks", responses: { "200": { description: "OK" } } },
        delete: { tags: ["Batches (Multi-Task)"], summary: "Delete a Batch", responses: { "200": { description: "OK" } } },
      },
      "/api/v1/batches/{id}/retry-failed": {
        post: { tags: ["Batches (Multi-Task)"], summary: "Retry all FAILED Tasks from their failed step", responses: { "200": { description: "OK" } } },
      },
      "/api/v1/batches/{id}/cancel": {
        post: { tags: ["Batches (Multi-Task)"], summary: "Cancel active Tasks in a Batch mid-flight", responses: { "200": { description: "OK" } } },
      },
      "/api/v1/batches/{id}/export": {
        get: { tags: ["Batches (Multi-Task)"], summary: "Export Batch results as CSV or JSON", responses: { "200": { description: "OK" } } },
      },
      "/api/v1/tasks": {
        get: { tags: ["Tasks"], summary: "List Tasks", responses: { "200": { description: "OK" } } },
        post: { tags: ["Tasks"], summary: "Create & enqueue a single Task", responses: { "201": { description: "Created" } } },
      },
      "/api/v1/tasks/{id}": {
        get: { tags: ["Tasks"], summary: "Get Task step-by-step execution trace and logs", responses: { "200": { description: "OK" } } },
      },
      "/api/v1/tasks/{id}/resume": {
        post: { tags: ["Tasks"], summary: "Resume a FAILED Task from its first non-completed step", responses: { "200": { description: "OK" } } },
      },
      "/api/v1/tasks/{id}/cancel": {
        post: { tags: ["Tasks"], summary: "Cancel a running Task mid-flight", responses: { "200": { description: "OK" } } },
      },
      "/api/v1/step-runs/{id}/retry": {
        post: {
          tags: ["Tasks"],
          summary: "Retry a single step run with optional inputOverride",
          requestBody: {
            content: {
              "application/json": {
                schema: { type: "object", properties: { inputOverride: { type: "object", example: { forcePass: true } } } },
              },
            },
          },
          responses: { "200": { description: "OK" } },
        },
      },
      "/api/v1/agent/claim": {
        post: {
          tags: ["Agent Pull Execution"],
          summary: "Atomically claim the next WAITING_AGENT step with a lease",
          requestBody: {
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    batchId: { type: "string", format: "uuid" },
                    workflow: { type: "string", example: "hybrid-agent-enrichment" },
                    stepKey: { type: "string", example: "agent_enrich" },
                    workerId: { type: "string", default: "agent-worker" },
                    leaseSeconds: { type: "integer", default: 300 },
                  },
                },
              },
            },
          },
          responses: { "200": { description: "Claimed step or { claimed: false, step: null }" } },
        },
      },
      "/api/v1/step-runs/{id}/complete": {
        post: {
          tags: ["Agent Pull Execution"],
          summary: "Submit validated JSON output for a claimed agent step and advance the task",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["output"],
                  properties: {
                    output: { type: "object", example: { summary: "Analyzed item", score: 92 } },
                    logs: { type: "array", items: { type: "string" } },
                  },
                },
              },
            },
          },
          responses: { "200": { description: "Completed" }, "400": { description: "SCHEMA_VALIDATION_ERROR" } },
        },
      },
      "/api/v1/step-runs/{id}/fail": {
        post: {
          tags: ["Agent Pull Execution"],
          summary: "Report failure for a claimed agent step (retryable returns it to WAITING_AGENT)",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["error"],
                  properties: {
                    error: { type: "string", example: "Temporary local timeout" },
                    retryable: { type: "boolean", default: false },
                    logs: { type: "array", items: { type: "string" } },
                  },
                },
              },
            },
          },
          responses: { "200": { description: "Updated" } },
        },
      },
      "/api/v1/schedules": {
        get: { tags: ["Schedules"], summary: "List Postgres/pg-boss cron schedules", responses: { "200": { description: "OK" } } },
        post: { tags: ["Schedules"], summary: "Create a scheduled Batch", responses: { "201": { description: "Created" } } },
      },
      "/api/v1/secrets": {
        get: { tags: ["Settings"], summary: "List secret names (never plaintext)", responses: { "200": { description: "OK" } } },
        post: { tags: ["Settings"], summary: "Save encrypted secret", responses: { "201": { description: "Created" } } },
      },
      "/api/v1/api-keys": {
        get: { tags: ["Settings"], summary: "List API key prefixes", responses: { "200": { description: "OK" } } },
        post: { tags: ["Settings"], summary: "Generate a new API key", responses: { "201": { description: "Created" } } },
      },
      "/api/v1/profile": {
        get: { tags: ["Profile"], summary: "Get current admin profile", responses: { "200": { description: "OK" } } },
        patch: { tags: ["Profile"], summary: "Update display name or email", responses: { "200": { description: "OK" } } },
      },
      "/api/v1/profile/password": {
        post: { tags: ["Profile"], summary: "Change password and revoke other active sessions", responses: { "200": { description: "Updated" } } },
      },
      "/api/v1/profile/logout-all": {
        post: { tags: ["Profile"], summary: "Revoke all active sessions across all devices", responses: { "200": { description: "Revoked" } } },
      },
      "/api/v1/integrations": {
        get: { tags: ["Integrations"], summary: "List configured outbound integrations (Slack, Discord, Signed Webhook)", responses: { "200": { description: "OK" } } },
        post: { tags: ["Integrations"], summary: "Create an encrypted outbound integration destination", responses: { "201": { description: "Created" } } },
      },
      "/api/v1/integrations/{id}": {
        get: { tags: ["Integrations"], summary: "Get integration metadata (never returns secrets)", responses: { "200": { description: "OK" } } },
        put: { tags: ["Integrations"], summary: "Update integration config, events, or active state", responses: { "200": { description: "OK" } } },
        delete: { tags: ["Integrations"], summary: "Delete an integration", responses: { "200": { description: "OK" } } },
      },
      "/api/v1/integrations/{id}/test": {
        post: { tags: ["Integrations"], summary: "Send an immediate test event to an integration", responses: { "200": { description: "Delivery result" } } },
      },
      "/api/v1/integrations/deliveries": {
        get: { tags: ["Integrations"], summary: "List recent integration delivery audit logs", responses: { "200": { description: "OK" } } },
      },
      "/api/v1/integrations/deliveries/{id}/replay": {
        post: { tags: ["Integrations"], summary: "Replay a failed or past integration delivery", responses: { "200": { description: "Re-enqueued" } } },
      },
    },
  };

  return NextResponse.json(spec, { headers: { "Cache-Control": "no-store" } });
}
