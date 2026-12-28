import { revokeApiKey } from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { fail, ok } from "@/lib/api";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request, { requiredScope: "admin" });
  if (!auth.authorized) return auth.response!;
  const { id } = await context.params;
  const deleted = await revokeApiKey(id);
  if (!deleted) return fail("NOT_FOUND", "API key not found.", 404);
  return ok({ deleted: true });
}
