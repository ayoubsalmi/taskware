import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  cancelBatch,
  cancelTask,
  claimNextAgentStep,
  completeAgentStep,
  createBatch,
  createTask,
  createWorkflow,
  failAgentStep,
  getBatchDetails,
  getTaskDetails,
  getWorkflow,
  importWorkflowFromYaml,
  listIntegrations,
  listWorkflows,
  notificationBindingSchema,
  resumeTask,
  retryBatchFailed,
  retryStep,
  stepInputSchema,
  ValidationError,
} from "@taskware/core";

function appBaseUrl(): string {
  return (process.env.TASKWARE_APP_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
}

function jsonText(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

export function createTaskwareMcpServer(): McpServer {
  const server = new McpServer({
    name: "taskware",
    version: "1.0.0",
  });

  // 1. list_workflows
  server.tool(
    "list_workflows",
    "List available Taskware workflow templates and their expected input schemas.",
    {
      activeOnly: z.boolean().optional().describe("Only return active workflows (default true)"),
    },
    async ({ activeOnly }) => {
      const list = await listWorkflows({ activeOnly: activeOnly ?? true });
      return jsonText(
        list.map((w) => ({
          id: w.id,
          slug: w.slug,
          name: w.name,
          description: w.description,
          stepCount: w.stepCount,
          inputSchema: w.inputSchema,
          isActive: w.isActive,
        }))
      );
    }
  );

  // 2. get_workflow
  server.tool(
    "get_workflow",
    "Get workflow metadata and ordered structured Action step definitions (secrets excluded) by ID or slug.",
    {
      workflowIdOrSlug: z.string().min(1),
    },
    async ({ workflowIdOrSlug }) => {
      const wf = await getWorkflow(workflowIdOrSlug);
      if (!wf) {
        return { isError: true, content: [{ type: "text", text: `Workflow "${workflowIdOrSlug}" not found.` }] };
      }
      return jsonText({
        ...wf,
        restEndpoint: `${appBaseUrl()}/api/v1/workflows/${wf.slug}/run`,
        dashboardUrl: `${appBaseUrl()}/workflows/${wf.id}`,
      });
    }
  );

  // 3. create_workflow
  server.tool(
    "create_workflow",
    "Create a new multi-step workflow template supporting both HTTP actions (executorType: 'http') and agent-side pull steps (executorType: 'agent').",
    {
      slug: z.string().min(1),
      name: z.string().min(1),
      description: z.string().optional(),
      inputSchema: z.record(z.unknown()).optional(),
      steps: z.array(stepInputSchema),
    },
    async (args) => {
      const created = await createWorkflow({
        slug: args.slug,
        name: args.name,
        description: args.description ?? "",
        inputSchema: args.inputSchema ?? {},
        isActive: true,
        steps: args.steps,
      });
      return jsonText({
        id: created.id,
        slug: created.slug,
        name: created.name,
        stepCount: created.stepCount,
        restEndpoint: `${appBaseUrl()}/api/v1/workflows/${created.slug}/run`,
        dashboardUrl: `${appBaseUrl()}/workflows/${created.id}`,
      });
    }
  );

  // 4. run_task
  server.tool(
    "run_task",
    "Run a single workflow task (validated against inputSchema). Supports autoResume and optional polling wait.",
    {
      workflow: z.string().min(1).describe("Workflow UUID or slug"),
      input: z.record(z.unknown()),
      autoResume: z.boolean().optional().default(false),
      waitForResult: z.boolean().optional().default(false),
      waitTimeoutSec: z.number().int().min(1).max(120).optional().default(60),
      notifications: z.array(notificationBindingSchema).optional(),
    },
    async ({ workflow, input, autoResume, waitForResult, waitTimeoutSec, notifications }) => {
      const created = await createTask({
        workflowIdOrSlug: workflow,
        inputData: input,
        triggerSource: "MCP",
        autoResume,
        notifications,
      });

      if (!waitForResult) {
        return jsonText({
          ...created,
          dashboardUrl: `${appBaseUrl()}/tasks/${created.taskId}`,
        });
      }

      const deadline = Date.now() + waitTimeoutSec * 1000;
      while (Date.now() < deadline) {
        const details = await getTaskDetails(created.taskId, { includePayloads: true });
        if (
          details &&
          (details.status === "COMPLETED" ||
            details.status === "FAILED" ||
            details.status === "CANCELLED")
        ) {
          const lastStep = details.steps[details.steps.length - 1];
          return jsonText({
            taskId: details.id,
            status: details.status,
            resumed: created.resumed,
            errorSummary: details.errorSummary,
            output: lastStep?.outputData ?? null,
            dashboardUrl: `${appBaseUrl()}/tasks/${details.id}`,
          });
        }
        await new Promise((r) => setTimeout(r, 1000));
      }

      return jsonText({
        ...created,
        timedOutWaiting: true,
        dashboardUrl: `${appBaseUrl()}/tasks/${created.taskId}`,
      });
    }
  );

  // 5. run_batch
  server.tool(
    "run_batch",
    "Launch a durable Multi-Task Batch executing a workflow across a JSON array of objects with bounded concurrency.",
    {
      workflow: z.string().min(1).describe("Workflow UUID or slug"),
      name: z.string().min(1),
      inputs: z.array(z.record(z.unknown())).min(1),
      concurrency: z.number().int().min(1).max(50).optional().default(3),
      notifications: z.array(notificationBindingSchema).optional(),
    },
    async ({ workflow, name, inputs, concurrency, notifications }) => {
      const batch = await createBatch({
        workflowIdOrSlug: workflow,
        name,
        inputs,
        concurrency,
        triggerSource: "MCP",
        notifications,
      });
      return jsonText({
        batchId: batch.id,
        name: batch.name,
        status: batch.status,
        totalTasks: batch.totalTasks,
        concurrency: batch.concurrency,
        dashboardUrl: `${appBaseUrl()}/batches/${batch.id}`,
      });
    }
  );

  // 6. get_batch_status
  server.tool(
    "get_batch_status",
    "Get a compact, context-friendly summary of a Batch run and its failed tasks.",
    {
      batchId: z.string().uuid(),
      includeFailedDetails: z.boolean().optional().default(true),
    },
    async ({ batchId, includeFailedDetails }) => {
      const details = await getBatchDetails(batchId);
      if (!details) {
        return { isError: true, content: [{ type: "text", text: `Batch "${batchId}" not found.` }] };
      }
      const runningCount = details.tasks.filter((t) => t.status === "RUNNING").length;
      const failedItems = includeFailedDetails
        ? details.tasks
            .filter((t) => t.status === "FAILED")
            .map((t) => ({
              taskId: t.id,
              input: t.inputData,
              failedStep: t.failedStepKey,
              failedStepRunId: t.failedStepRunId,
              errorSummary: t.errorSummary,
            }))
        : [];
      return jsonText({
        batchId: details.id,
        name: details.name,
        status: details.status,
        progressPercent: details.progressPercent,
        total: details.totalTasks,
        completed: details.completedTasks,
        running: runningCount,
        failed: details.failedTasks,
        avgDurationMs: details.avgDurationMs,
        failedItems,
        dashboardUrl: `${appBaseUrl()}/batches/${details.id}`,
      });
    }
  );

  // 7. get_task_details
  server.tool(
    "get_task_details",
    "Inspect step-by-step execution status for a task. Set includePayloads=false (default) to keep context compact.",
    {
      taskId: z.string().uuid(),
      includePayloads: z.boolean().optional().default(false),
    },
    async ({ taskId, includePayloads }) => {
      const details = await getTaskDetails(taskId, { includePayloads });
      if (!details) {
        return { isError: true, content: [{ type: "text", text: `Task "${taskId}" not found.` }] };
      }
      return jsonText({
        ...details,
        dashboardUrl: `${appBaseUrl()}/tasks/${details.id}`,
      });
    }
  );

  // 8. retry_batch_failed
  server.tool(
    "retry_batch_failed",
    "Retry all FAILED tasks inside a Batch, resuming each from its failed step without re-running completed upstream steps.",
    {
      batchId: z.string().uuid(),
    },
    async ({ batchId }) => {
      const result = await retryBatchFailed(batchId);
      return jsonText({
        ...result,
        dashboardUrl: `${appBaseUrl()}/batches/${batchId}`,
      });
    }
  );

  // 9. resume_task
  server.tool(
    "resume_task",
    "Resume a FAILED or CANCELLED task from its first non-completed step, reusing cached upstream step outputs.",
    {
      taskId: z.string().uuid(),
    },
    async ({ taskId }) => {
      const result = await resumeTask(taskId);
      return jsonText({
        ...result,
        dashboardUrl: `${appBaseUrl()}/tasks/${taskId}`,
      });
    }
  );

  // 10. retry_step
  server.tool(
    "retry_step",
    "Surgically retry a single step run, optionally providing an inputOverride JSON object to fix bad inputs.",
    {
      stepRunId: z.string().uuid(),
      inputOverride: z.record(z.unknown()).optional(),
    },
    async ({ stepRunId, inputOverride }) => {
      const result = await retryStep(stepRunId, inputOverride);
      return jsonText({
        ...result,
        dashboardUrl: `${appBaseUrl()}/tasks/${result.taskId}`,
      });
    }
  );

  // 11. cancel_run
  server.tool(
    "cancel_run",
    "Cancel an active Batch or Task mid-flight.",
    {
      batchId: z.string().uuid().optional(),
      taskId: z.string().uuid().optional(),
    },
    async ({ batchId, taskId }) => {
      if (batchId) return jsonText(await cancelBatch(batchId));
      if (taskId) return jsonText(await cancelTask(taskId));
      return {
        isError: true,
        content: [{ type: "text", text: "Provide either batchId or taskId." }],
      };
    }
  );

  // 12. claim_next_step
  server.tool(
    "claim_next_step",
    "Atomically claim the next WAITING_AGENT step for agent-side execution (returns instructions, upstream outputs, outputSchema, and leaseExpiresAt).",
    {
      batchId: z.string().uuid().optional(),
      workflow: z.string().min(1).optional(),
      stepKey: z.string().min(1).optional(),
      workerId: z.string().min(1).max(120).optional().default("mcp-agent"),
      leaseSeconds: z.number().int().min(10).max(3600).optional().default(300),
    },
    async (args) => {
      const step = await claimNextAgentStep(args);
      if (!step) {
        return jsonText({ claimed: false, step: null });
      }
      return jsonText({
        claimed: true,
        step,
        dashboardUrl: `${appBaseUrl()}/tasks/${step.taskId}`,
      });
    }
  );

  // 13. complete_step
  server.tool(
    "complete_step",
    "Submit the JSON output for a claimed agent step. Output is validated against outputSchema before advancing the task to the next step.",
    {
      stepRunId: z.string().uuid(),
      output: z.unknown(),
      logs: z.array(z.string()).max(100).optional(),
    },
    async ({ stepRunId, output, logs }) => {
      try {
        const result = await completeAgentStep(stepRunId, { output, logs });
        return jsonText({
          ...result,
          dashboardUrl: `${appBaseUrl()}/tasks/${result.taskId}`,
        });
      } catch (err) {
        if (err instanceof ValidationError) {
          return {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: JSON.stringify(
                  {
                    error: err.message,
                    code: err.code,
                    details: err.details,
                    hint: "Fix the JSON output to satisfy outputSchema and call complete_step again; your lease remains active.",
                  },
                  null,
                  2
                ),
              },
            ],
          };
        }
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: err instanceof Error ? err.message : String(err),
            },
          ],
        };
      }
    }
  );

  // 14. fail_step
  server.tool(
    "fail_step",
    "Report a failure for a claimed agent step. Set retryable=true to return it to WAITING_AGENT if retries remain.",
    {
      stepRunId: z.string().uuid(),
      error: z.string().min(1).max(2000),
      retryable: z.boolean().optional().default(false),
      logs: z.array(z.string()).max(100).optional(),
    },
    async ({ stepRunId, error, retryable, logs }) => {
      const result = await failAgentStep(stepRunId, { error, retryable, logs });
      return jsonText({
        ...result,
        dashboardUrl: `${appBaseUrl()}/tasks/${result.taskId}`,
      });
    }
  );

  // 15. list_integrations
  server.tool(
    "list_integrations",
    "List configured outbound notification integrations (Slack, Discord, Signed Webhooks) so you can attach them via notifications on run_batch or run_task.",
    {
      activeOnly: z.boolean().optional().describe("Only return active integrations (default true)"),
    },
    async ({ activeOnly }) => {
      const list = await listIntegrations({ activeOnly: activeOnly ?? true });
      return jsonText(
        list.map((i) => ({
          id: i.id,
          name: i.name,
          type: i.type,
          configMeta: i.configMeta,
          defaultEvents: i.defaultEvents,
          isActive: i.isActive,
        }))
      );
    }
  );

  // 16. import_workflow_yaml
  server.tool(
    "import_workflow_yaml",
    "Create or update a workflow (including parallel DAG dependsOn and runIf conditions) from a YAML definition.",
    {
      yaml: z.string().min(1),
      upsert: z.boolean().optional().default(true),
    },
    async ({ yaml, upsert }) => {
      const wf = await importWorkflowFromYaml(yaml, { upsert });
      if (!wf) {
        return { isError: true, content: [{ type: "text", text: "Failed to import workflow YAML." }] };
      }
      return jsonText({
        id: wf.id,
        slug: wf.slug,
        name: wf.name,
        stepCount: wf.stepCount,
        dashboardUrl: `${appBaseUrl()}/workflows/${wf.id}`,
      });
    }
  );

  // Resources
  server.resource(
    "batch-failures",
    new ResourceTemplate("batch://{batchId}/failures", { list: undefined }),
    async (uri, { batchId }) => {
      const details = await getBatchDetails(String(batchId));
      const failures = details
        ? details.tasks
            .filter((t) => t.status === "FAILED")
            .map((t) => ({
              taskId: t.id,
              input: t.inputData,
              failedStep: t.failedStepKey,
              failedStepRunId: t.failedStepRunId,
              errorSummary: t.errorSummary,
            }))
        : [];
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify({ batchId, failures }, null, 2),
          },
        ],
      };
    }
  );

  server.resource(
    "task-step-payload",
    new ResourceTemplate("task://{taskId}/step/{stepKey}/payload", { list: undefined }),
    async (uri, { taskId, stepKey }) => {
      const details = await getTaskDetails(String(taskId), { includePayloads: true });
      const step = details?.steps.find((s) => s.stepKey === String(stepKey)) ?? null;
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify({ taskId, stepKey, step }, null, 2),
          },
        ],
      };
    }
  );

  return server;
}
