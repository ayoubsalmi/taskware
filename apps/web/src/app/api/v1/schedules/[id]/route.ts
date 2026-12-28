import { deleteSchedule, toggleSchedule, toggleScheduleBodySchema } from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { fail, ok, parseBody } from "@/lib/api";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;
  const parsed = await parseBody(request, toggleScheduleBodySchema);
  if (!parsed.ok) return parsed.response;
  const { id } = await context.params;
  const updated = await toggleSchedule(id, parsed.data.isActive);
  if (!updated) return fail("NOT_FOUND", "Schedule not found.", 404);
  return ok({ schedule: updated });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;
  const { id } = await context.params;
  const deleted = await deleteSchedule(id);
  if (!deleted) return fail("NOT_FOUND", "Schedule not found.", 404);
  return ok({ deleted: true });
}
