# Taskware

> **Self-hosted, resumable Batch (Multi-Task) & HTTP/Agent DAG pipeline orchestrator with YAML workflows, real-time SSE, a visual debugger, and a native MCP server.**

![Taskware Demo Preview](./docs/media/taskware-demo.gif)

- Watch the full English narrated + subtitled demo: **[`docs/media/taskware-demo.mp4`](./docs/media/taskware-demo.mp4)** (`1280×720`, ~107s, burned-in + embedded English subtitles)
- Subtitles: **[`docs/media/taskware-demo.srt`](./docs/media/taskware-demo.srt)** · Storyboard & recording tips: **[`docs/DEMO_VIDEO_SCRIPT.md`](./docs/DEMO_VIDEO_SCRIPT.md)**

---

## Why Taskware?

AI agents are great at calling tools — until you ask them to run a multi-step pipeline across dozens of items, survive flaky APIs, and resume from Step 2 without starting over.

- **Single Database:** PostgreSQL + Drizzle ORM + `pg-boss` (no Redis, no Temporal, no serverless timeouts).
- **Non-Linear DAG Workflows & Declarative YAML:** Parallel fan-out/fan-in (`dependsOn`), safe conditional branching (`runIf` with `SKIPPED` status), Visual + YAML editor, `POST /api/v1/workflows/import-yaml`, `GET /api/v1/workflows/:id/export-yaml`, and starter templates in `examples/workflows/` (`parallel-dag-demo.yaml`, `github-repo-audit.yaml`).
- **3-Level Resumable Checkpointing:** Resume a failed Task (`resume_task`), surgically retry a single step with an optional JSON patch (`retry_step`), or retry only failed items in a Batch (`retry_batch_failed`) — completed upstream steps never re-run.
- **Hybrid HTTP + Agent-Side Pull Steps:** Steps with `executorType: "agent"` pause in `WAITING_AGENT` so **OpenClaw**, **OpenCode**, or local pull-workers can claim them (`claim_next_step`), run code on their own machine, and submit `outputSchema`-validated JSON (`complete_step` / `fail_step`). Expired leases are reclaimed automatically every minute.
- **Real-Time Live Updates (SSE):** PostgreSQL `LISTEN/NOTIFY` backed `GET /api/v1/events` stream updates Batch and Task views live.
- **Unified Lifecycle Integrations:** Pluggable **Slack (Block Kit)**, **Discord (Embeds)**, and **Signed Webhooks (HMAC-SHA256)** configured in `/integrations`, with per-Workflow defaults, per-Batch/per-Task overrides, delivery audit logs, and one-click replay.
- **Native MCP Server:** **16 focused tools** (including `import_workflow_yaml`) + 2 resources over both `stdio` and `Streamable HTTP` (`/mcp`).
- **Security & Admin Profile:** SSRF redirect guard (`ALLOW_PRIVATE_NETWORKS=false` by default in production), AES-256-GCM encrypted vault + URL-encoded secret redaction, scoped API keys (`run`, `mcp`, `admin`), HMAC-verified edge sessions with `token_version` revocation, login rate limiting, security headers, and non-root Docker images.
- **Storage-Aware Pruning:** Daily `pg-boss` job clears bulky `input_data`/`output_data` on `COMPLETED` Tasks after 48h while **preserving `logs`** and **never pruning `FAILED` Tasks**.

## Quickstart (Local Dev)

```bash
cp .env.example .env
pnpm install
docker compose --profile demo up -d postgres demo-api
export $(grep -v '^#' .env | xargs)
pnpm db:migrate
pnpm db:seed
pnpm dev
```

- Web UI: `http://127.0.0.1:3000` (default login from `.env`, rotatable in **Profile**)
- MCP Streamable HTTP: `http://127.0.0.1:3002/mcp`
- Demo Flaky API: `http://127.0.0.1:4001`
- Reset locked-out admin password: `pnpm reset-password <new-password-min-12-chars>`

## Tests & YAML Examples

- Run unit tests: `pnpm test`
- Run Postgres integration tests: `pnpm test:integration`
- Starter DAG YAML workflows:
  - [`examples/workflows/parallel-dag-demo.yaml`](./examples/workflows/parallel-dag-demo.yaml) — parallel HTTP fan-out → `agent_merge` fan-in → conditional `finalize_high` / `finalize_low`
  - [`examples/workflows/github-repo-audit.yaml`](./examples/workflows/github-repo-audit.yaml) — multi-branch GitHub repo audit pipeline

## Run the Live MCP Demo

```bash
pnpm demo:run
```

Exercises both seeded demo workflows live against your local stack:
1. **`demo-enrichment`** — 3-step HTTP pipeline (`fetch` → `enrich` → `finalize`). `beta-flaky` auto-retries a simulated `503`; `gamma-fail` pauses at Step 2 (`422`) and heals surgically via MCP `retry_step({ inputOverride: { forcePass: true } })` to `4/4 COMPLETED`.
2. **`hybrid-agent-enrichment`** — 3-step Hybrid HTTP + Agent pipeline (`fetch` [HTTP] → `agent_enrich` [AGENT PULL] → `finalize` [HTTP]).

## Integrations

- **OpenClaw:** `integrations/openclaw/openclaw.json` + `integrations/openclaw/SKILL.md`
- **OpenCode:** `integrations/opencode/opencode.json`
- **OpenAPI 3.1:** `GET /api/v1/openapi.json`

## License

**AGPL-3.0** — GNU Affero General Public License v3.0. See [LICENSE](./LICENSE).
