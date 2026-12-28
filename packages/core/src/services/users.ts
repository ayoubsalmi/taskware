import { eq } from "drizzle-orm";
import { hashPassword, verifyPassword } from "../crypto/auth.js";
import { getDb } from "../db/client.js";
import { users } from "../db/schema.js";
import { ValidationError } from "../validation/json-schema.js";

export interface SafeUser {
  id: string;
  email: string;
  displayName: string;
  role: string;
  tokenVersion: number;
  passwordChangedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

function toSafeUser(row: typeof users.$inferSelect): SafeUser {
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    role: row.role,
    tokenVersion: row.tokenVersion,
    passwordChangedAt: row.passwordChangedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

let dummyHashCache: string | null = null;
function getDummyHash(): string {
  if (!dummyHashCache) {
    dummyHashCache = hashPassword("taskware-timing-dummy-password");
  }
  return dummyHashCache;
}

export async function ensureInitialAdminUser(): Promise<SafeUser> {
  const db = getDb();
  const [existing] = await db.select().from(users).limit(1);
  if (existing) return toSafeUser(existing);

  const adminEmail = (process.env.TASKWARE_ADMIN_EMAIL || "admin@taskware.local")
    .trim()
    .toLowerCase();
  const adminPassword = process.env.TASKWARE_ADMIN_PASSWORD || "change-me-now";

  if (
    process.env.NODE_ENV === "production" &&
    (!process.env.TASKWARE_ADMIN_PASSWORD ||
      process.env.TASKWARE_ADMIN_PASSWORD === "change-me-now")
  ) {
    throw new Error(
      "TASKWARE_ADMIN_PASSWORD must be configured to a strong password in production."
    );
  }

  await db
    .insert(users)
    .values({
      email: adminEmail,
      displayName: "Admin",
      passwordHash: hashPassword(adminPassword),
      role: "admin",
      tokenVersion: 1,
    })
    .onConflictDoNothing();

  const [created] = await db.select().from(users).limit(1);
  if (!created) throw new Error("Failed to bootstrap initial admin user.");
  return toSafeUser(created);
}

export async function getPrimaryAdminUser(): Promise<SafeUser> {
  return ensureInitialAdminUser();
}

export async function getUserById(id: string): Promise<SafeUser | null> {
  const db = getDb();
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return row ? toSafeUser(row) : null;
}

export async function authenticateUser(
  email: string,
  password: string
): Promise<SafeUser | null> {
  await ensureInitialAdminUser();
  const normalized = email.trim().toLowerCase();
  const db = getDb();
  const [row] = await db.select().from(users).where(eq(users.email, normalized)).limit(1);
  if (!row) {
    verifyPassword(password, getDummyHash());
    return null;
  }
  const ok = verifyPassword(password, row.passwordHash);
  return ok ? toSafeUser(row) : null;
}

export async function updateUserProfile(
  userId: string,
  input: { displayName?: string; email?: string }
): Promise<SafeUser> {
  const db = getDb();
  const updates: Partial<typeof users.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (input.displayName !== undefined) {
    updates.displayName = input.displayName.trim();
  }
  if (input.email !== undefined) {
    updates.email = input.email.trim().toLowerCase();
  }
  const [updated] = await db
    .update(users)
    .set(updates)
    .where(eq(users.id, userId))
    .returning();
  if (!updated) throw new Error("User not found.");
  return toSafeUser(updated);
}

export async function changeUserPassword(
  userId: string,
  input: { currentPassword: string; newPassword: string }
): Promise<SafeUser> {
  const db = getDb();
  const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!row) throw new Error("User not found.");

  if (!verifyPassword(input.currentPassword, row.passwordHash)) {
    throw new ValidationError("Current password is incorrect.");
  }
  if (input.newPassword === input.currentPassword) {
    throw new ValidationError("New password must be different from your current password.");
  }

  const now = new Date();
  const [updated] = await db
    .update(users)
    .set({
      passwordHash: hashPassword(input.newPassword),
      tokenVersion: row.tokenVersion + 1,
      passwordChangedAt: now,
      updatedAt: now,
    })
    .where(eq(users.id, userId))
    .returning();
  return toSafeUser(updated);
}

export async function revokeAllUserSessions(userId: string): Promise<SafeUser> {
  const db = getDb();
  const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!row) throw new Error("User not found.");
  const [updated] = await db
    .update(users)
    .set({
      tokenVersion: row.tokenVersion + 1,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning();
  return toSafeUser(updated);
}

export async function resetUserPassword(
  newPassword: string,
  email?: string
): Promise<SafeUser> {
  if (!newPassword || newPassword.length < 12) {
    throw new ValidationError("New password must be at least 12 characters.");
  }
  const primary = await ensureInitialAdminUser();
  const db = getDb();
  const [row] = email
    ? await db
        .select()
        .from(users)
        .where(eq(users.email, email.trim().toLowerCase()))
        .limit(1)
    : await db.select().from(users).where(eq(users.id, primary.id)).limit(1);
  if (!row) throw new Error("Target user not found.");

  const now = new Date();
  const [updated] = await db
    .update(users)
    .set({
      passwordHash: hashPassword(newPassword),
      tokenVersion: row.tokenVersion + 1,
      passwordChangedAt: now,
      updatedAt: now,
    })
    .where(eq(users.id, row.id))
    .returning();
  return toSafeUser(updated);
}
