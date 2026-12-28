-- Taskware v1.0 Initial Schema (Workflow -> Task -> Batch -> Step Run)
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Migration tracking
CREATE TABLE IF NOT EXISTS schema_migrations (
  filename    text PRIMARY KEY,
  applied_at  timestamptz NOT NULL DEFAULT now()
);

-- 1. Workflows (Reusable HTTP pipeline templates)
CREATE TABLE IF NOT EXISTS workflows (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug            text UNIQUE NOT NULL,
  name            text NOT NULL,
  description     text NOT NULL DEFAULT '',
  input_schema    jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active       boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- 2. Workflow Steps (Ordered HTTP Actions with contracts)
CREATE TABLE IF NOT EXISTS workflow_steps (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id          uuid NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  step_key             text NOT NULL,
  name                 text NOT NULL,
  order_index          integer NOT NULL,
  executor_type        text NOT NULL DEFAULT 'http',
  instructions         text NOT NULL DEFAULT '',
  method               text NOT NULL DEFAULT 'POST',
  url_template         text NOT NULL DEFAULT '',
  query_template       jsonb NOT NULL DEFAULT '{}'::jsonb,
  headers_template     jsonb NOT NULL DEFAULT '{}'::jsonb,
  mapping_mode         text NOT NULL DEFAULT 'passthrough',
  body_template        jsonb,
  timeout_seconds      integer NOT NULL DEFAULT 60,
  max_retries          integer NOT NULL DEFAULT 3,
  retry_backoff_sec    integer NOT NULL DEFAULT 15,
  retry_on_statuses    integer[] NOT NULL DEFAULT ARRAY[408,429,500,502,503,504],
  input_schema         jsonb NOT NULL DEFAULT '{}'::jsonb,
  output_schema        jsonb NOT NULL DEFAULT '{}'::jsonb,
  output_extract_path  text,
  is_active            boolean NOT NULL DEFAULT true,
  icon_type            text NOT NULL DEFAULT 'custom',
  UNIQUE (workflow_id, step_key)
);

-- 3. Named Encrypted Secrets (AES-256-GCM)
CREATE TABLE IF NOT EXISTS secrets (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text UNIQUE NOT NULL,
  encrypted_value text NOT NULL,
  description     text NOT NULL DEFAULT '',
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- 4. Batches (Multi-Task runs: 1 Workflow x N JSON Inputs)
CREATE TABLE IF NOT EXISTS batches (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id      uuid NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  parent_batch_id  uuid REFERENCES batches(id) ON DELETE SET NULL,
  name             text NOT NULL,
  trigger_source   text NOT NULL DEFAULT 'UI',
  is_template      boolean NOT NULL DEFAULT false,
  concurrency      integer NOT NULL DEFAULT 3,
  inputs_raw       jsonb NOT NULL DEFAULT '[]'::jsonb,
  status           text NOT NULL DEFAULT 'PENDING',
  total_tasks      integer NOT NULL DEFAULT 0,
  completed_tasks  integer NOT NULL DEFAULT 0,
  failed_tasks     integer NOT NULL DEFAULT 0,
  started_at       timestamptz,
  completed_at     timestamptz,
  cancelled_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

-- 5. Tasks (Single pipeline execution, standalone or child of a Batch)
CREATE TABLE IF NOT EXISTS tasks (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id       uuid NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  batch_id          uuid REFERENCES batches(id) ON DELETE CASCADE,
  trigger_source    text NOT NULL DEFAULT 'UI',
  input_data        jsonb NOT NULL DEFAULT '{}'::jsonb,
  input_fingerprint text NOT NULL,
  status            text NOT NULL DEFAULT 'PENDING',
  error_summary     text,
  started_at        timestamptz,
  completed_at      timestamptz,
  cancelled_at      timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

-- 6. Step Runs (Execution record + checkpointed output per step)
CREATE TABLE IF NOT EXISTS step_runs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id          uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  workflow_step_id uuid REFERENCES workflow_steps(id) ON DELETE SET NULL,
  step_key         text NOT NULL,
  step_name        text NOT NULL,
  order_index      integer NOT NULL,
  status           text NOT NULL DEFAULT 'PENDING',
  attempt          integer NOT NULL DEFAULT 0,
  http_status      integer,
  request_snapshot jsonb,
  input_data       jsonb,
  output_data      jsonb,
  payload_pruned   boolean NOT NULL DEFAULT false,
  logs             jsonb NOT NULL DEFAULT '[]'::jsonb,
  duration_ms      integer,
  started_at       timestamptz,
  completed_at     timestamptz,
  claimed_by       text,
  lease_expires_at timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

-- 7. Schedules (Synced 1:1 with pg-boss cron schedules in Postgres)
CREATE TABLE IF NOT EXISTS schedules (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id      uuid NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  batch_id         uuid NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  name             text NOT NULL,
  cron_expression  text NOT NULL,
  is_active        boolean NOT NULL DEFAULT true,
  last_run_at      timestamptz,
  next_run_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- 8. API Keys (For REST API & MCP Streamable HTTP)
CREATE TABLE IF NOT EXISTS api_keys (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name         text NOT NULL,
  key_prefix   text NOT NULL,
  key_hash     text UNIQUE NOT NULL,
  scopes       text[] NOT NULL DEFAULT ARRAY['run','mcp'],
  last_used_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Key Indexes
CREATE INDEX IF NOT EXISTS idx_steps_workflow ON workflow_steps(workflow_id, order_index);
CREATE INDEX IF NOT EXISTS idx_tasks_batch ON tasks(batch_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_resume ON tasks(workflow_id, input_fingerprint, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_step_runs_task ON step_runs(task_id, order_index);
CREATE INDEX IF NOT EXISTS idx_step_runs_waiting_agent ON step_runs(status, lease_expires_at);
CREATE INDEX IF NOT EXISTS idx_batches_parent ON batches(parent_batch_id, created_at DESC);
