import {
  deleteWorkflow,
  getWorkflow,
  updateWorkflow,
  updateWorkflowBodySchema,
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
  const wf = await getWorkflow(id);
  if (!wf) return fail("NOT_FOUND", "Workflow not found.", 404);
  return ok({ workflow: wf });
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request, { requiredScope: "admin" });
  if (!auth.authorized) return auth.response!;
  const parsed = await parseBody(request, updateWorkflowBodySchema);
  if (!parsed.ok) return parsed.response;
  try {
    const { id } = await context.params;
    const updated = await updateWorkflow(id, parsed.data);
    if (!updated) return fail("NOT_FOUND", "Workflow not found.", 404);
    return ok({ workflow: updated });
  } catch (err) {
    return handleError(err, "Failed to update workflow.");
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request, { requiredScope: "admin" });
  if (!auth.authorized) return auth.response!;
  const { id } = await context.params;
  const deleted = await deleteWorkflow(id);
  if (!deleted) return fail("NOT_FOUND", "Workflow not found.", 404);
  return ok({ deleted: true });
}
