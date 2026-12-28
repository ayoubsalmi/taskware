import { eq } from "drizzle-orm";
import { getDb } from "../db/client.js";
import { secrets } from "../db/schema.js";
import { decryptSecret, encryptSecret } from "../crypto/secrets.js";

export interface SecretMeta {
  id: string;
  name: string;
  description: string;
  createdAt: Date;
  updatedAt: Date;
}

export async function listSecrets(): Promise<SecretMeta[]> {
  const db = getDb();
  return db
    .select({
      id: secrets.id,
      name: secrets.name,
      description: secrets.description,
      createdAt: secrets.createdAt,
      updatedAt: secrets.updatedAt,
    })
    .from(secrets)
    .orderBy(secrets.name);
}

export async function upsertSecret(input: {
  name: string;
  value: string;
  description?: string;
}): Promise<SecretMeta> {
  const normalizedName = input.name.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "_");
  if (!normalizedName) {
    throw new Error("Secret name is required.");
  }
  const encryptedValue = encryptSecret(input.value);
  const db = getDb();
  const now = new Date();

  const [row] = await db
    .insert(secrets)
    .values({
      name: normalizedName,
      encryptedValue,
      description: input.description ?? "",
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: secrets.name,
      set: {
        encryptedValue,
        description: input.description ?? "",
        updatedAt: now,
      },
    })
    .returning({
      id: secrets.id,
      name: secrets.name,
      description: secrets.description,
      createdAt: secrets.createdAt,
      updatedAt: secrets.updatedAt,
    });

  return row;
}

export async function deleteSecret(id: string): Promise<boolean> {
  const db = getDb();
  const [deleted] = await db
    .delete(secrets)
    .where(eq(secrets.id, id))
    .returning({ id: secrets.id });
  return Boolean(deleted);
}

export async function getDecryptedSecretsMap(): Promise<Record<string, string>> {
  const db = getDb();
  const rows = await db
    .select({ name: secrets.name, encryptedValue: secrets.encryptedValue })
    .from(secrets);
  const map: Record<string, string> = {};
  for (const row of rows) {
    try {
      map[row.name] = decryptSecret(row.encryptedValue);
    } catch {
      // Skip corrupted or undecryptable secret so unrelated workflows keep running
    }
  }
  return map;
}
