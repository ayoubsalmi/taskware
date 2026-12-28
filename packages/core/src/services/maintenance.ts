import { getPool } from "../db/client.js";

/**
 * Clears bulky `input_data` and `output_data` JSONB payloads older than `olderThanHours`
 * ONLY for step runs belonging to COMPLETED tasks.
 * FAILED tasks keep their cached upstream outputs so they remain resumable.
 * `logs` are ALWAYS preserved.
 */
export async function pruneOldCompletedPayloads(
  olderThanHours: number = Number(process.env.PAYLOAD_RETENTION_HOURS || 48)
): Promise<number> {
  const hours = Math.max(0, Number.isFinite(olderThanHours) ? olderThanHours : 48);
  const pool = getPool();

  const result = await pool.query(
    `
    UPDATE step_runs sr
    SET
      input_data = NULL,
      output_data = NULL,
      payload_pruned = true,
      updated_at = now()
    FROM tasks t
    WHERE sr.task_id = t.id
      AND t.status = 'COMPLETED'
      AND sr.payload_pruned = false
      AND sr.created_at <= (now() - ($1::int || ' hours')::interval)
    `,
    [Math.floor(hours)]
  );

  return result.rowCount ?? 0;
}
