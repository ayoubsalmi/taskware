"use client";

import React, { useEffect, useState } from "react";

interface OpenApiSpec {
  info: { title: string; version: string; description: string };
  paths: Record<
    string,
    Record<
      string,
      {
        tags?: string[];
        summary?: string;
        requestBody?: { content?: { "application/json"?: { schema?: unknown } } };
      }
    >
  >;
}

const MCP_TOOLS = [
  { name: "list_workflows", args: "{ activeOnly?: boolean }", desc: "List workflow templates and their input schemas." },
  { name: "get_workflow", args: "{ workflowIdOrSlug: string }", desc: "Fetch workflow metadata and structured Action steps." },
  { name: "create_workflow", args: "{ slug, name, description?, inputSchema?, steps }", desc: "Create a new multi-step HTTP workflow template." },
  { name: "run_task", args: "{ workflow, input: object, autoResume?, waitForResult? }", desc: "Run a single validated Task with optional auto-resume." },
  { name: "run_batch", args: "{ workflow, name, inputs: object[], concurrency? }", desc: "Launch a JSON-only Multi-Task Batch across N items." },
  { name: "get_batch_status", args: "{ batchId, includeFailedDetails? }", desc: "Compact summary of Batch progress and failed Tasks." },
  { name: "get_task_details", args: "{ taskId, includePayloads? }", desc: "Inspect step statuses, logs, and optional payloads." },
  { name: "retry_batch_failed", args: "{ batchId }", desc: "Retry all FAILED Tasks from their exact failed step." },
  { name: "resume_task", args: "{ taskId }", desc: "Resume a FAILED Task reusing cached upstream outputs." },
  { name: "retry_step", args: "{ stepRunId, inputOverride?: object }", desc: "Surgically retry one step with an optional JSON patch." },
  { name: "cancel_run", args: "{ batchId? | taskId? }", desc: "Cancel an active Batch or Task mid-flight." },
  { name: "claim_next_step", args: "{ batchId?, workflow?, stepKey?, workerId?, leaseSeconds? }", desc: "Atomically claim the next WAITING_AGENT step with a lease." },
  { name: "complete_step", args: "{ stepRunId, output, logs? }", desc: "Submit validated JSON output for a claimed agent step and advance the Task." },
  { name: "fail_step", args: "{ stepRunId, error, retryable?, logs? }", desc: "Report failure on a claimed agent step (retryable requeues to WAITING_AGENT)." },
  { name: "list_integrations", args: "{ activeOnly?: boolean }", desc: "List configured Slack, Discord, and Signed Webhook destinations." },
  { name: "import_workflow_yaml", args: "{ yaml: string, upsert?: boolean }", desc: "Create or update a DAG workflow (dependsOn + runIf) from YAML." },
];

const METHOD_BADGE: Record<string, string> = {
  get: "bg-blue-500/10 text-blue-500 border-blue-500/25",
  post: "bg-emerald-500/10 text-emerald-500 border-emerald-500/25",
  put: "bg-amber-500/10 text-amber-500 border-amber-500/25",
  patch: "bg-purple-500/10 text-purple-500 border-purple-500/25",
  delete: "bg-rose-500/10 text-rose-500 border-rose-500/25",
};

const AGENT_CONFIGS = {
  openclaw: {
    label: "OpenClaw",
    file: "~/.openclaw/openclaw.json  (plus integrations/openclaw/SKILL.md)",
    code: `{
  "mcp": {
    "servers": {
      "taskware": {
        "command": "node",
        "args": ["/ABSOLUTE/PATH/TO/taskware/apps/mcp/dist/stdio.js"],
        "env": {
          "DATABASE_URL": "postgresql://taskware:taskware@127.0.0.1:5439/taskware",
          "TASKWARE_ENCRYPTION_KEY": "your-encryption-key",
          "TASKWARE_APP_URL": "http://127.0.0.1:3000"
        }
      }
    }
  }
}`,
    note: "Copy integrations/openclaw/SKILL.md into ~/.openclaw/skills/taskware/SKILL.md so OpenClaw knows to use run_batch, poll compact status, and surgically retry failed steps.",
  },
  opencode: {
    label: "OpenCode",
    file: "opencode.json  (or ~/.config/opencode/opencode.json)",
    code: `{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "taskware": {
        "type": "remote",
        "url": "http://127.0.0.1:3002/mcp",
        "headers": {
          "Authorization": "Bearer tw_live_YOUR_API_KEY"
        },
        "enabled": true
      }
    }
  }
}`,
    note: "Generate your API key in Settings & MCP. For local stdio mode, use type: \"local\" and command: [\"node\", \"/path/to/taskware/apps/mcp/dist/stdio.js\"].",
  },
  claude: {
    label: "Claude / Cursor / Antigravity",
    file: "mcp_config.json / claude_desktop_config.json",
    code: `{
  "mcpServers": {
    "taskware": {
      "url": "http://127.0.0.1:3002/mcp",
      "headers": {
        "Authorization": "Bearer tw_live_YOUR_API_KEY"
      }
    }
  }
}`,
    note: "Works over Streamable HTTP (/mcp) or local stdio (apps/mcp/dist/stdio.js).",
  },
} as const;

export default function DocsPage() {
  const [spec, setSpec] = useState<OpenApiSpec | null>(null);
  const [section, setSection] = useState<"integrations" | "rest" | "mcp" | "mapper" | "concepts">("integrations");
  const [agentTab, setAgentTab] = useState<keyof typeof AGENT_CONFIGS>("openclaw");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/v1/openapi.json");
      if (res.ok) setSpec(await res.json());
    })();
  }, []);

  const grouped: Record<string, Array<{ method: string; path: string; summary: string; schema?: unknown }>> = {};
  if (spec) {
    for (const [path, methods] of Object.entries(spec.paths)) {
      for (const [method, op] of Object.entries(methods)) {
        const tag = op.tags?.[0] || "General";
        grouped[tag] = grouped[tag] ?? [];
        grouped[tag].push({
          method,
          path,
          summary: op.summary || "",
          schema: op.requestBody?.content?.["application/json"]?.schema,
        });
      }
    }
  }

  const activeAgent = AGENT_CONFIGS[agentTab];

  return (
    <div className="space-y-6 pb-16">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Docs &amp; Integrations</h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            Workflow → Task → Batch (Multi-Task) architecture, OpenClaw &amp; OpenCode setup, REST API v1, and MCP server reference.
          </p>
        </div>
        <a
          href="/api/v1/openapi.json"
          download="taskware-openapi.json"
          className="rounded-lg border border-brand-500/30 bg-brand-500/10 px-4 py-2 text-xs font-semibold text-brand-600 transition hover:bg-brand-500/20 dark:text-brand-400"
        >
          Download OpenAPI 3.1 JSON
        </a>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-gray-200 pb-3 dark:border-gray-800">
        {(
          [
            { id: "integrations", label: "OpenClaw & OpenCode" },
            { id: "rest", label: "REST API v1" },
            { id: "mcp", label: "MCP Server (16 Tools)" },
            { id: "mapper", label: "Action Contract & Mapper" },
            { id: "concepts", label: "Core Concepts" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSection(tab.id)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
              section === tab.id
                ? "bg-brand-500 text-white"
                : "text-gray-500 hover:bg-gray-100 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-white/5 dark:hover:text-white"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {section === "integrations" && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(Object.keys(AGENT_CONFIGS) as Array<keyof typeof AGENT_CONFIGS>).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setAgentTab(key)}
                className={`rounded-lg border px-3.5 py-2 text-xs font-semibold cursor-pointer ${
                  agentTab === key
                    ? "border-brand-500 bg-brand-500/10 text-brand-600 dark:text-brand-400"
                    : "border-gray-200 text-gray-500 dark:border-gray-800"
                }`}
              >
                {AGENT_CONFIGS[key].label}
              </button>
            ))}
          </div>

          <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-mono text-xs text-gray-500">{activeAgent.file}</div>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(activeAgent.code);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                className="rounded-lg bg-brand-500 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                {copied ? "Copied!" : "Copy Config"}
              </button>
            </div>
            <pre className="mt-3 overflow-auto rounded-xl bg-gray-950 p-4 font-mono text-xs text-emerald-300 custom-scrollbar">
              {activeAgent.code}
            </pre>
            <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">{activeAgent.note}</p>
          </div>

          <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
            <h2 className="text-base font-bold">Agent-Side Pull Steps (Hybrid HTTP + Agent Code)</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
              When code must execute on the agent&apos;s own machine (local repos, browser sessions, LLM reasoning), set a step&apos;s <code className="font-mono text-brand-500">executorType</code> to <code className="font-mono">&quot;agent&quot;</code>. The worker runs upstream HTTP steps, pauses at <code className="font-mono text-brand-500">WAITING_AGENT</code>, and lets OpenClaw/OpenCode or any pull-worker execute the step with lease expiry reclamation and <code className="font-mono">outputSchema</code> validation.
            </p>
            <pre className="mt-3 overflow-auto rounded-xl bg-gray-950 p-4 font-mono text-xs text-indigo-300 custom-scrollbar">{`// Agent pull loop (MCP tools or REST /api/v1/agent/claim)
1. claim_next_step({ workflow: "hybrid-agent-enrichment", workerId: "openclaw-1" })
2. Execute local code using step.stepInput, step.upstreamSteps, and step.instructions
3. complete_step({ stepRunId: step.stepRunId, output: { summary: "...", score: 92 } })
   // Invalid JSON returns SCHEMA_VALIDATION_ERROR while keeping your lease active.
   // On transient errors: fail_step({ stepRunId, error: "...", retryable: true })`}</pre>
          </div>
        </div>
      )}

      {section === "concepts" && (
        <div className="grid gap-4 md:grid-cols-2">
          {[
            {
              title: "DAG Workflows (dependsOn + runIf) & YAML",
              body: "A Workflow defines a non-linear DAG of HTTP and Agent steps stored in Postgres. Use `dependsOn` for parallel fan-out/fan-in and `runIf` for safe conditional branching (false branches become `SKIPPED`). Edit visually or via the YAML tab, REST (`import-yaml` / `export-yaml`), or MCP (`import_workflow_yaml`).",
            },
            {
              title: "Real-Time Streaming (SSE)",
              body: "PostgreSQL `LISTEN/NOTIFY` broadcasts task, batch, and step state transitions through `GET /api/v1/events` so Batch and Task pages update live without aggressive polling.",
            },
            {
              title: "Tasks & Batches (Multi-Task)",
              body: "A Task is one execution of a Workflow. A Batch runs 1 Workflow across N JSON objects with bounded concurrency. Every item is validated against `workflow.inputSchema` before queuing.",
            },
            {
              title: "3-Level Checkpointed Resume",
              body: "Completed steps cache `output_data`. Resume a single Task (`resume_task`), retry one step with an `inputOverride` (`retry_step`), or retry only failed Tasks in a Batch (`retry_batch_failed`).",
            },
            {
              title: "PostgreSQL Schedules (pg-boss)",
              body: "Cron schedules and daily 48h payload pruning live directly inside Postgres via `pg-boss` — no Redis, no `pg_cron`, no HTTP self-callbacks. Failed Task payloads stay intact for resume.",
            },
            {
              title: "Lifecycle Integrations (Slack / Discord / Webhook)",
              body: "Configure encrypted destinations in `/integrations`. Attach them as Workflow defaults or per-Batch/per-Task overrides via UI, REST, or MCP (`notifications: [{ integrationId, events }]`). Generic webhooks include `X-Taskware-Signature-256` HMAC-SHA256 signatures.",
            },
            {
              title: "License (AGPL-3.0)",
              body: "Taskware is licensed under the GNU Affero General Public License v3.0 (AGPL-3.0) to protect against closed-source SaaS clones while remaining free and open source for self-hosting.",
            },
          ].map((card) => (
            <div key={card.title} className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
              <h2 className="font-bold">{card.title}</h2>
              <p className="mt-2 text-xs leading-relaxed text-gray-500 dark:text-gray-400">{card.body}</p>
            </div>
          ))}
        </div>
      )}

      {section === "mapper" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
            <h2 className="text-base font-bold">Mapper Expressions</h2>
            <div className="mt-3 grid gap-2 text-xs font-mono text-gray-600 dark:text-gray-300">
              <div><span className="text-brand-500">{`{{input.item}}`}</span> — initial task input field</div>
              <div><span className="text-brand-500">{`{{prev.summary}}`}</span> — previous completed step output</div>
              <div><span className="text-brand-500">{`{{steps.fetch.output.url}}`}</span> — specific upstream step by <code>stepKey</code></div>
              <div><span className="text-brand-500">{`{{prev.items[].link}}`}</span> — array pluck projection</div>
              <div><span className="text-brand-500">{`{{input.forcePass ?? false}}`}</span> — fallback default literal</div>
              <div><span className="text-brand-500">{`{{input.query | urlencode}}`}</span> — safe pipes (<code>urlencode</code>, <code>json</code>, <code>string</code>, <code>number</code>, <code>join(',')</code>)</div>
              <div><span className="text-brand-500">{`{{secrets.OPENAI_API_KEY}}`}</span> — decrypted at runtime, auto-redacted as <code>[REDACTED]</code> in logs</div>
            </div>
          </div>

          <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
            <h2 className="text-base font-bold">DAG <code>dependsOn</code> &amp; <code>runIf</code> Conditions</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
              Declare upstream step keys in <code className="font-mono">dependsOn</code> to run steps in parallel and fan back in. Add a <code className="font-mono">runIf</code> expression evaluated by a safe AST parser (no <code className="font-mono">eval</code>) supporting <code className="font-mono">==</code>, <code className="font-mono">!=</code>, <code className="font-mono">&gt;</code>, <code className="font-mono">&gt;=</code>, <code className="font-mono">&lt;</code>, <code className="font-mono">&lt;=</code>, <code className="font-mono">&amp;&amp;</code>, <code className="font-mono">||</code>, <code className="font-mono">!</code>, <code className="font-mono">contains</code>, <code className="font-mono">startsWith</code>, <code className="font-mono">endsWith</code>, and <code className="font-mono">exists</code>. Steps whose condition evaluates to false are marked <code className="font-mono text-gray-500">SKIPPED</code>.
            </p>
            <pre className="mt-3 overflow-auto rounded-xl bg-gray-950 p-4 font-mono text-xs text-emerald-300 custom-scrollbar">{`- stepKey: agent_merge
  executorType: agent
  dependsOn: [fetch_primary, fetch_secondary]
  instructions: Merge both outputs and return { summary, score }.

- stepKey: finalize_high
  executorType: http
  dependsOn: [agent_merge]
  runIf: "{{steps.agent_merge.output.score}} >= 80"
  request:
    method: POST
    url: https://api.example.com/finalize`}</pre>
          </div>
        </div>
      )}

      {section === "rest" && (
        <div className="space-y-6">
          {Object.entries(grouped).map(([tag, ops]) => (
            <section key={tag} className="space-y-2.5">
              <h2 className="text-sm font-bold uppercase tracking-wider text-gray-400">{tag}</h2>
              {ops.map((op) => (
                <details key={`${op.method}-${op.path}`} className="rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
                  <summary className="flex cursor-pointer flex-wrap items-center gap-3 px-4 py-3">
                    <span className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold uppercase ${METHOD_BADGE[op.method] || "border-gray-500/20 bg-gray-500/10 text-gray-500"}`}>
                      {op.method}
                    </span>
                    <span className="font-mono text-xs font-semibold text-gray-900 dark:text-white">{op.path}</span>
                    <span className="text-xs text-gray-500">{op.summary}</span>
                  </summary>
                  <div className="border-t border-gray-200 p-4 dark:border-gray-800">
                    {op.schema ? (
                      <pre className="overflow-auto rounded-xl bg-gray-950 p-3 font-mono text-xs text-gray-200 custom-scrollbar">
                        {JSON.stringify(op.schema, null, 2)}
                      </pre>
                    ) : (
                      <p className="text-xs text-gray-500">
                        Requires <code className="font-mono">Authorization: Bearer YOUR_API_KEY</code> or <code className="font-mono">x-api-key</code> header.
                      </p>
                    )}
                  </div>
                </details>
              ))}
            </section>
          ))}
        </div>
      )}

      {section === "mcp" && (
        <div className="table-wrapper rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
          <table>
            <thead className="bg-gray-50 text-left text-xs uppercase tracking-wider text-gray-500 dark:bg-gray-900">
              <tr>
                <th className="px-4 py-3">Tool</th>
                <th className="px-4 py-3">Arguments</th>
                <th className="px-4 py-3">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-xs dark:divide-gray-800">
              {MCP_TOOLS.map((t) => (
                <tr key={t.name}>
                  <td className="px-4 py-3 font-mono font-bold text-brand-500">{t.name}</td>
                  <td className="px-4 py-3 font-mono text-gray-500">{t.args}</td>
                  <td className="px-4 py-3 text-gray-600 dark:text-gray-300">{t.desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
