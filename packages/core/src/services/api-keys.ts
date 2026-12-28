import { desc, eq } from "drizzle-orm";
import { getDb } from "../db/client.js";
import { apiKeys } from "../db/schema.js";
import { generateApiKey, hashApiKey } from "../crypto/auth.js";

export interface ApiKeyMeta {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt: Date | null;
  createdAt: Date;
}

export async function listApiKeys(): Promise<ApiKeyMeta[]> {
  const db = getDb();
  return db
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      keyPrefix: apiKeys.keyPrefix,
      scopes: apiKeys.scopes,
      lastUsedAt: apiKeys.lastUsedAt,
      createdAt: apiKeys.createdAt,
    })
    .from(apiKeys)
    .orderBy(desc(apiKeys.createdAt));
}

export async function createApiKey(input: {
  name: string;
  scopes?: string[];
}): Promise<{ apiKey: ApiKeyMeta; rawKey: string }> {
  const name = input.name.trim();
  if (!name) throw new Error("API key name is required.");
  const { rawKey, prefix, hash } = generateApiKey();
  const db = getDb();
  const [row] = await db
    .insert(apiKeys)
    .values({
      name,
      keyPrefix: prefix,
      keyHash: hash,
      scopes: input.scopes ?? ["run", "mcp"],
    })
    .returning({
      id: apiKeys.id,
      name: apiKeys.name,
      keyPrefix: apiKeys.keyPrefix,
      scopes: apiKeys.scopes,
      lastUsedAt: apiKeys.lastUsedAt,
      createdAt: apiKeys.createdAt,
    });
  return { apiKey: row, rawKey };
}

export async function revokeApiKey(id: string): Promise<boolean> {
  const db = getDb();
  const [deleted] = await db
    .delete(apiKeys)
    .where(eq(apiKeys.id, id))
    .returning({ id: apiKeys.id });
  return Boolean(deleted);
}

export async function verifyApiKey(rawKey: string | null | undefined): Promise<ApiKeyMeta | null> {
  if (!rawKey || rawKey.trim().length < 8) return null;
  const hash = hashApiKey(rawKey.trim());
  const db = getDb();
  const [row] = await db
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      keyPrefix: apiKeys.keyPrefix,
      scopes: apiKeys.scopes,
      lastUsedAt: apiKeys.lastUsedAt,
      createdAt: apiKeys.createdAt,
    })
    .from(apiKeys)
    .where(eq(apiKeys.keyHash, hash))
    .limit(1);

  if (!row) return null;

  await db
    .update(apiKeys)
    .set({ lastUsedAt: new Date() })
    .where(eq(apiKeys.id, row.id));

  return row;
}
