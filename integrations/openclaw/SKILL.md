---
name: taskware
description: Offload durable multi-step HTTP pipelines and multi-item Batch jobs to Taskware via MCP, inspect compact status, and surgically retry failed steps without re-running completed work.
---

# Taskware Skill (for OpenClaw)

Use Taskware whenever a user asks you to run a **multi-step HTTP/AI/scraping workflow** across **multiple items (a Batch)** or any single long-running task that needs retries, observability, and checkpointed resume.

## Best-Practice Workflow

1. **Discover workflows first:**
   - Call `list_workflows` to find available templates and their slugs.
   - Call `get_workflow` with the chosen slug to inspect its `inputSchema` and ordered Action `steps` (including each step's `outputSchema`).
2. **Validate inputs before launching:**
   - Build a clean JSON array of objects matching `workflow.inputSchema`.
   - For 1 item, call `run_task({ workflow, input, autoResume: true })`.
   - For 2+ items, call `run_batch({ workflow, name, inputs, concurrency })`.
3. **Keep context compact when polling:**
   - Call `get_batch_status({ batchId, includeFailedDetails: true })`.
   - Call `get_task_details({ taskId, includePayloads: false })` first; only fetch full payloads via the `task://{taskId}/step/{stepKey}/payload` resource when debugging a specific failure.
4. **Recover surgically (never re-run completed steps):**
   - If a task failed due to bad/missing input on one step, call `retry_step({ stepRunId, inputOverride })`.
   - If multiple items failed due to a transient outage or expired key, fix the issue and call `retry_batch_failed({ batchId })`.
   - For a single failed task, call `resume_task({ taskId })`.
5. **Always share the dashboard link:**
   - Include the returned `dashboardUrl` so the human operator can inspect logs or retry steps visually.

## Running Agent-Side Code (`executorType: "agent"`)

For hybrid workflows (e.g. `hybrid-agent-enrichment`) where a step must run code, local tools, or LLM reasoning on your own machine:

1. Launch the Batch normally with `run_batch`. Taskware executes upstream `http` steps and pauses `agent` steps in `WAITING_AGENT`.
2. Call `claim_next_step({ batchId, workerId: "openclaw" })` to atomically lease the next ready step. You receive `instructions`, `stepInput`, `upstreamSteps`, `outputSchema`, and `leaseExpiresAt`.
3. Run your local code/reasoning and submit the JSON result via `complete_step({ stepRunId, output })`.
   - If `output` fails `outputSchema`, Taskware returns `SCHEMA_VALIDATION_ERROR` **without dropping your lease**, so fix the JSON and call `complete_step` again.
4. If you hit a transient error, call `fail_step({ stepRunId, error, retryable: true })` to return the step to `WAITING_AGENT`.
5. Expired leases are automatically reclaimed every minute by the worker, so progress survives context limits and restarts.

## Authoring DAG Workflows via YAML

Use `import_workflow_yaml({ yaml, upsert: true })` to create or update non-linear DAG workflows directly from YAML:

- Set `dependsOn: [step_a, step_b]` to run independent steps in parallel and fan back in.
- Set `runIf: "{{steps.agent_merge.output.score}} >= 80"` to conditionally branch (false branches are marked `SKIPPED`).
- Starter templates: `examples/workflows/parallel-dag-demo.yaml` and `examples/workflows/github-repo-audit.yaml`.

## Attaching Outbound Notifications (Slack / Discord / Webhooks)

1. Call `list_integrations` to discover configured destination IDs.
2. Pass `notifications: [{ integrationId, events: ["batch.completed", "batch.failed", "batch.waiting_agent"] }]` to `run_batch` or `run_task`.
