-- Taskware v1.3: Non-Linear DAG Steps (dependsOn, runIf) + Atomic batch.waiting_agent Dedup

ALTER TABLE workflow_steps
  ADD COLUMN IF NOT EXISTS depends_on text[];

ALTER TABLE workflow_steps
  ADD COLUMN IF NOT EXISTS run_if text;

ALTER TABLE step_runs
  ADD COLUMN IF NOT EXISTS depends_on text[];

-- Clean up any historical duplicate batch.waiting_agent rows before adding unique partial index
DELETE FROM integration_deliveries a
USING integration_deliveries b
WHERE a.ctid > b.ctid
  AND a.event_type = 'batch.waiting_agent'
  AND b.event_type = 'batch.waiting_agent'
  AND a.integration_id = b.integration_id
  AND a.entity_type = b.entity_type
  AND a.entity_id = b.entity_id;

CREATE UNIQUE INDEX IF NOT EXISTS idx_deliveries_batch_waiting_once
  ON integration_deliveries (integration_id, entity_type, entity_id, event_type)
  WHERE event_type = 'batch.waiting_agent';
