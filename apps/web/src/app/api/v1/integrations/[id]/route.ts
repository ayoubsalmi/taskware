import {
  deleteIntegration,
  getIntegration,
  updateIntegration,
  updateIntegrationBodySchema,
} from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { fail, handleError, ok, parseBody } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;
  const { id } = await context.params;
  const item = await getIntegration(id);
  if (!item) return fail("NOT_FOUND", "Integration not found.", 404);
  return ok({ integration: item });
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request, { requiredScope: "admin" });
  if (!auth.authorized) return auth.response!;
  const parsed = await parseBody(request, updateIntegrationBodySchema);
  if (!parsed.ok) return parsed.response;
  try {
    const { id } = await context.params;
    const updated = await updateIntegration(id, parsed.data);
    if (!updated) return fail("NOT_FOUND", "Integration not found.", 404);
    return ok({ integration: updated });
  } catch (err) {
    return handleError(err, "Failed to update integration.");
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request, { requiredScope: "admin" });
  if (!auth.authorized) return auth.response!;
  const { id } = await context.params;
  const deleted = await deleteIntegration(id);
  if (!deleted) return fail("NOT_FOUND", "Integration not found.", 404);
  return ok({ deleted: true });
}
