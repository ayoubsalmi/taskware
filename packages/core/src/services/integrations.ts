import crypto from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { decryptSecret, encryptSecret } from "../crypto/secrets.js";
import { getDb } from "../db/client.js";
import {
  integrationDeliveries,
  integrations,
  type NotificationBindingRow,
} from "../db/schema.js";
import { fetchWithSsrfGuard } from "../executor/ssrf.js";
import { getIntegrationAdapter } from "../integrations/registry.js";
import type { IntegrationType, TaskwareEvent } from "../integrations/types.js";
import { enqueueIntegrationDeliver } from "../queue/boss.js";
import { ValidationError } from "../validation/json-schema.js";
import {
  createIntegrationBodySchema,
  updateIntegrationBodySchema,
} from "../contracts/api-schemas.js";
import type { z } from "zod";

function toSafeIntegration(row: typeof integrations.$inferSelect) {
  return {
    id: row.id,
    name: row.name,
    type: row.type as IntegrationType,
    configMeta: row.configMeta,
    defaultEvents: row.defaultEvents,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function listIntegrations(options?: { activeOnly?: boolean }) {
  const db = getDb();
  const rows = options?.activeOnly
    ? await db
        .select()
        .from(integrations)
        .where(eq(integrations.isActive, true))
        .orderBy(desc(integrations.createdAt))
    : await db.select().from(integrations).orderBy(desc(integrations.createdAt));

  return rows.map(toSafeIntegration);
}

export async function getIntegration(id: string) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(integrations)
    .where(eq(integrations.id, id))
    .limit(1);
  return row ? toSafeIntegration(row) : null;
}

export async function createIntegration(
  rawInput: z.input<typeof createIntegrationBodySchema>
) {
  const input = createIntegrationBodySchema.parse(rawInput);
  const adapter = getIntegrationAdapter(input.type);

  const parsedCfg = adapter.configSchema.safeParse(input.config);
  if (!parsedCfg.success) {
    throw new ValidationError(
      `Invalid ${adapter.label} configuration.`,
      parsedCfg.error.issues.map((i) => ({
        path: i.path.join(".") || "$",
        message: i.message,
      }))
    );
  }

  await adapter.validateDestination(parsedCfg.data);
  const configMeta = adapter.extractSafeMeta(parsedCfg.data);
  const configEncrypted = encryptSecret(JSON.stringify(parsedCfg.data));

  const db = getDb();
  const [row] = await db
    .insert(integrations)
    .values({
      name: input.name.trim(),
      type: input.type,
      configEncrypted,
      configMeta,
      defaultEvents: input.defaultEvents,
      isActive: input.isActive,
    })
    .returning();

  return toSafeIntegration(row);
}

export async function updateIntegration(
  id: string,
  rawInput: z.input<typeof updateIntegrationBodySchema>
) {
  const input = updateIntegrationBodySchema.parse(rawInput);
  const db = getDb();
  const [existing] = await db
    .select()
    .from(integrations)
    .where(eq(integrations.id, id))
    .limit(1);
  if (!existing) return null;

  const nextType = (input.type ?? existing.type) as IntegrationType;
  let configEncrypted = existing.configEncrypted;
  let configMeta = existing.configMeta;

  if (input.config !== undefined) {
    const adapter = getIntegrationAdapter(nextType);
    const parsedCfg = adapter.configSchema.safeParse(input.config);
    if (!parsedCfg.success) {
      throw new ValidationError(
        `Invalid ${adapter.label} configuration.`,
        parsedCfg.error.issues.map((i) => ({
          path: i.path.join(".") || "$",
          message: i.message,
        }))
      );
    }
    await adapter.validateDestination(parsedCfg.data);
    configMeta = adapter.extractSafeMeta(parsedCfg.data);
    configEncrypted = encryptSecret(JSON.stringify(parsedCfg.data));
  }

  const [updated] = await db
    .update(integrations)
    .set({
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.type !== undefined ? { type: input.type } : {}),
      ...(input.defaultEvents !== undefined ? { defaultEvents: input.defaultEvents } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      configEncrypted,
      configMeta,
      updatedAt: new Date(),
    })
    .where(eq(integrations.id, id))
    .returning();

  return toSafeIntegration(updated);
}

export async function deleteIntegration(id: string): Promise<boolean> {
  const db = getDb();
  const [deleted] = await db
    .delete(integrations)
    .where(eq(integrations.id, id))
    .returning({ id: integrations.id });
  return Boolean(deleted);
}

export async function listIntegrationDeliveries(options?: {
  integrationId?: string;
  limit?: number;
}) {
  const db = getDb();
  return db
    .select({
      id: integrationDeliveries.id,
      integrationId: integrationDeliveries.integrationId,
      integrationName: integrations.name,
      integrationType: integrations.type,
      eventType: integrationDeliveries.eventType,
      entityType: integrationDeliveries.entityType,
      entityId: integrationDeliveries.entityId,
      status: integrationDeliveries.status,
      attempt: integrationDeliveries.attempt,
      httpStatus: integrationDeliveries.httpStatus,
      errorMessage: integrationDeliveries.errorMessage,
      durationMs: integrationDeliveries.durationMs,
      deliveredAt: integrationDeliveries.deliveredAt,
      createdAt: integrationDeliveries.createdAt,
    })
    .from(integrationDeliveries)
    .leftJoin(integrations, eq(integrationDeliveries.integrationId, integrations.id))
    .where(
      options?.integrationId
        ? eq(integrationDeliveries.integrationId, options.integrationId)
        : undefined
    )
    .orderBy(desc(integrationDeliveries.createdAt))
    .limit(options?.limit ?? 50);
}

export async function emitLifecycleEvent(
  event: TaskwareEvent,
  bindings: NotificationBindingRow[],
  options: {
    entityType: "batch" | "task";
    entityId: string;
    dedupeOncePerEntity?: boolean;
  }
): Promise<number> {
  if (!bindings || bindings.length === 0) return 0;

  const matchingIds = Array.from(
    new Set(
      bindings
        .filter((b) => Array.isArray(b.events) && b.events.includes(event.type))
        .map((b) => b.integrationId)
    )
  );
  if (matchingIds.length === 0) return 0;

  const db = getDb();
  const activeIntegrations = await db
    .select({ id: integrations.id })
    .from(integrations)
    .where(and(inArray(integrations.id, matchingIds), eq(integrations.isActive, true)));

  let enqueued = 0;
  for (const integ of activeIntegrations) {
    if (options.dedupeOncePerEntity) {
      const [existing] = await db
        .select({ id: integrationDeliveries.id })
        .from(integrationDeliveries)
        .where(
          and(
            eq(integrationDeliveries.integrationId, integ.id),
            eq(integrationDeliveries.entityType, options.entityType),
            eq(integrationDeliveries.entityId, options.entityId),
            eq(integrationDeliveries.eventType, event.type)
          )
        )
        .limit(1);
      if (existing) continue;
    }

    const inserted = await db
      .insert(integrationDeliveries)
      .values({
        integrationId: integ.id,
        eventType: event.type,
        entityType: options.entityType,
        entityId: options.entityId,
        payload: event as unknown as Record<string, unknown>,
        status: "PENDING",
      })
      .onConflictDoNothing()
      .returning();

    const delivery = inserted[0];
    if (!delivery) continue;

    await enqueueIntegrationDeliver(delivery.id, {
      singletonKey: `${integ.id}:${options.entityType}:${options.entityId}:${event.type}`,
    });
    enqueued++;
  }

  return enqueued;
}

const MAX_DELIVERY_ATTEMPTS = 4;

export async function deliverIntegrationJob(deliveryId: string) {
  const db = getDb();
  const [delivery] = await db
    .select()
    .from(integrationDeliveries)
    .where(eq(integrationDeliveries.id, deliveryId))
    .limit(1);
  if (!delivery) return null;

  const [integ] = await db
    .select()
    .from(integrations)
    .where(eq(integrations.id, delivery.integrationId))
    .limit(1);

  if (!integ || !integ.isActive) {
    const [updated] = await db
      .update(integrationDeliveries)
      .set({
        status: "FAILED",
        errorMessage: !integ ? "Integration no longer exists." : "Integration is disabled.",
      })
      .where(eq(integrationDeliveries.id, delivery.id))
      .returning();
    return updated;
  }

  const attempt = delivery.attempt + 1;
  const started = Date.now();
  try {
    const adapter = getIntegrationAdapter(integ.type as IntegrationType);
    const rawConfig = JSON.parse(decryptSecret(integ.configEncrypted));
    const parsedConfig = adapter.configSchema.parse(rawConfig);
    await adapter.validateDestination(parsedConfig);

    const req = adapter.buildRequest(
      parsedConfig,
      delivery.payload as unknown as TaskwareEvent,
      delivery.id
    );

    const res = await fetchWithSsrfGuard(
      req.url,
      {
        method: "POST",
        headers: req.headers,
        body: req.body,
        signal: AbortSignal.timeout(10_000),
      },
      { maxRedirects: 0 }
    );

    const durationMs = Date.now() - started;

    if (res.ok) {
      const [updated] = await db
        .update(integrationDeliveries)
        .set({
          status: "SENT",
          attempt,
          httpStatus: res.status,
          errorMessage: null,
          durationMs,
          deliveredAt: new Date(),
        })
        .where(eq(integrationDeliveries.id, delivery.id))
        .returning();
      return updated;
    }

    const respText = (await res.text().catch(() => "")).slice(0, 300);
    const retryable = res.status === 429 || res.status >= 500;
    const retryAfterHeader = Number(res.headers.get("retry-after") || "0");
    const delaySec =
      retryAfterHeader > 0
        ? Math.min(300, retryAfterHeader)
        : Math.min(300, 5 * 2 ** (attempt - 1));

    if (retryable && attempt < MAX_DELIVERY_ATTEMPTS && delivery.entityType !== "test") {
      const [updated] = await db
        .update(integrationDeliveries)
        .set({
          status: "PENDING",
          attempt,
          httpStatus: res.status,
          errorMessage: `HTTP ${res.status}: ${respText || "Retrying..."}`,
          durationMs,
        })
        .where(eq(integrationDeliveries.id, delivery.id))
        .returning();
      await enqueueIntegrationDeliver(delivery.id, { startAfterSeconds: delaySec });
      return updated;
    }

    const [updated] = await db
      .update(integrationDeliveries)
      .set({
        status: "FAILED",
        attempt,
        httpStatus: res.status,
        errorMessage: `HTTP ${res.status}: ${respText || res.statusText}`,
        durationMs,
      })
      .where(eq(integrationDeliveries.id, delivery.id))
      .returning();
    return updated;
  } catch (err) {
    const durationMs = Date.now() - started;
    const msg = err instanceof Error ? err.message : String(err);

    if (attempt < MAX_DELIVERY_ATTEMPTS && delivery.entityType !== "test") {
      const delaySec = Math.min(300, 5 * 2 ** (attempt - 1));
      const [updated] = await db
        .update(integrationDeliveries)
        .set({
          status: "PENDING",
          attempt,
          errorMessage: `${msg} (retrying in ${delaySec}s)`,
          durationMs,
        })
        .where(eq(integrationDeliveries.id, delivery.id))
        .returning();
      await enqueueIntegrationDeliver(delivery.id, { startAfterSeconds: delaySec });
      return updated;
    }

    const [updated] = await db
      .update(integrationDeliveries)
      .set({
        status: "FAILED",
        attempt,
        errorMessage: msg,
        durationMs,
      })
      .where(eq(integrationDeliveries.id, delivery.id))
      .returning();
    return updated;
  }
}

export async function testIntegration(integrationId: string) {
  const db = getDb();
  const integ = await getIntegration(integrationId);
  if (!integ) return null;

  const appUrl = (process.env.TASKWARE_APP_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
  const sampleEvent: TaskwareEvent = {
    id: crypto.randomUUID(),
    type: "task.completed",
    occurredAt: new Date().toISOString(),
    workflow: {
      id: "00000000-0000-0000-0000-000000000000",
      slug: "taskware-test",
      name: "Taskware Test Notification",
    },
    task: {
      id: crypto.randomUUID(),
      status: "COMPLETED",
      stepKey: "test_ping",
      dashboardUrl: `${appUrl}/integrations`,
    },
  };

  const [delivery] = await db
    .insert(integrationDeliveries)
    .values({
      integrationId,
      eventType: sampleEvent.type,
      entityType: "test",
      entityId: integrationId,
      payload: sampleEvent as unknown as Record<string, unknown>,
      status: "PENDING",
    })
    .returning();

  return deliverIntegrationJob(delivery.id);
}

export async function replayIntegrationDelivery(deliveryId: string) {
  const db = getDb();
  const [updated] = await db
    .update(integrationDeliveries)
    .set({
      status: "PENDING",
      errorMessage: null,
      deliveredAt: null,
    })
    .where(eq(integrationDeliveries.id, deliveryId))
    .returning();
  if (!updated) return null;

  await enqueueIntegrationDeliver(updated.id);
  return updated;
}
