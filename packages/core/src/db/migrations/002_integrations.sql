-- Taskware v1.1: Unified Lifecycle Integrations (Slack, Discord, Signed Webhooks)

CREATE TABLE IF NOT EXISTS integrations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name             text NOT NULL,
  type             text NOT NULL,
  config_encrypted text NOT NULL,
  config_meta      jsonb NOT NULL DEFAULT '{}'::jsonb,
  default_events   text[] NOT NULL DEFAULT ARRAY['batch.completed','batch.failed','task.failed'],
  is_active        boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS integration_deliveries (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  integration_id  uuid NOT NULL REFERENCES integrations(id) ON DELETE CASCADE,
  event_type      text NOT NULL,
  entity_type     text NOT NULL,
  entity_id       text NOT NULL,
  payload         jsonb NOT NULL DEFAULT '{}'::jsonb,
  status          text NOT NULL DEFAULT 'PENDING',
  attempt         integer NOT NULL DEFAULT 0,
  http_status     integer,
  error_message   text,
  duration_ms     integer,
  delivered_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_deliveries_integration
  ON integration_deliveries(integration_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_deliveries_entity
  ON integration_deliveries(entity_type, entity_id);

-- Provider-agnostic notification bindings on Workflows (defaults), Batches, and Tasks
ALTER TABLE workflows
  ADD COLUMN IF NOT EXISTS default_notifications jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE batches
  ADD COLUMN IF NOT EXISTS notifications jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE tasks
  ADD COLUMN IF NOT EXISTS notifications jsonb NOT NULL DEFAULT '[]'::jsonb;
