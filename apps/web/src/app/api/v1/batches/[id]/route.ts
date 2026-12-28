import { eq } from "drizzle-orm";
import { batches, getBatchDetails, getDb } from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { fail, ok } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;
  const { id } = await context.params;
  const details = await getBatchDetails(id);
  if (!details) return fail("NOT_FOUND", "Batch not found.", 404);
  return ok({ batch: details });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request, { requiredScope: "admin" });
  if (!auth.authorized) return auth.response!;
  const { id } = await context.params;
  const db = getDb();
  const [deleted] = await db
    .delete(batches)
    .where(eq(batches.id, id))
    .returning({ id: batches.id });
  if (!deleted) return fail("NOT_FOUND", "Batch not found.", 404);
  return ok({ deleted: true });
}
