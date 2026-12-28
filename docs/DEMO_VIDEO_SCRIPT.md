# Taskware Demo Video Script & Recording Guide (English + Subtitles)

Ready-made deliverables generated from this script:
- **Full English Narrated + Subtitled Video:** [`docs/media/taskware-demo.mp4`](./media/taskware-demo.mp4)
- **English Subtitles (SRT):** [`docs/media/taskware-demo.srt`](./media/taskware-demo.srt)
- **GitHub README Preview GIF:** [`docs/media/taskware-demo.gif`](./media/taskware-demo.gif)

---

## Storyboard (10 Scenes)

| # | Scene | Visual | English Narration / Subtitles |
|---|-------|--------|-------------------------------|
| 1 | Intro | Title Card | Meet Taskware — a self-hosted, resumable batch and AI pipeline orchestrator built on a single PostgreSQL database. |
| 2 | Workflows | `/workflows` | Define reusable HTTP and hybrid agent workflows once, with JSON Schema input validation and zero Redis or serverless lock-in. |
| 3 | Visual & YAML DAG | `/workflows/:id` (YAML tab) | Author non-linear DAG workflows visually or in clean YAML — with parallel fan-out, conditional run-if branches, encrypted secrets, and output schemas. |
| 4 | Batch Execution | `/batches/:id` (3/4 FAILED) | Run a multi-task batch across any JSON array. Flaky 503 errors auto-retry cleanly, while fatal 422 errors pause without losing upstream progress. |
| 5 | Step Debugger | `/tasks/:id` (Step 2 !) | Inspect every step's JSON input, output, and logs. Step one is already cached and completed, so you never waste time or tokens re-running it. |
| 6 | Surgical Recovery | `/batches/:id` (4/4 COMPLETED) | Patch the failed step's input from the UI or via MCP retry step. Taskware resumes from Step two and completes the entire batch four out of four. |
| 7 | Hybrid Agent Pull | `/tasks/:id` (`WAITING_AGENT`) | Need code or LLM reasoning on the agent's own machine? Agent Pull Steps pause in waiting-agent so OpenClaw or OpenCode can claim, execute locally, and submit schema-validated JSON. |
| 8 | Parallel DAG · Live SSE | `/tasks/:id` (`parallel-dag-demo`) | Parallel steps fan out automatically, fan back in to an agent step, skip unmatched conditional branches cleanly, and stream progress live over server-sent events. |
| 9 | Integrations | `/integrations` | Push lifecycle alerts to Slack, Discord, or HMAC-signed webhooks per workflow, batch, or task — with full delivery logs and one-click replay. |
| 10 | Outro / CTA | Outro Card | Self-hosted. Open source under AGPL 3.0. Sixteen MCP tools ready for OpenClaw and OpenCode. Start with docker compose up. |

---

## Tips for Recording Your Own Screencast
- Use **Dark Mode** on `http://localhost:3000` with **125% browser zoom** for crisp text on mobile feeds.
- Run `pnpm demo:run` in a split terminal while recording — it paces both `demo-enrichment` and `hybrid-agent-enrichment` cleanly and prints direct dashboard URLs.
- Cut a **10–15 second GIF** showing `gamma-fail` recovering from `3/4 FAILED` to `4/4 COMPLETED` for the top of `README.md` (GitHub doesn't autoplay videos with audio).
- Always keep **burned-in English subtitles** — most X, Reddit, and LinkedIn viewers watch muted.
