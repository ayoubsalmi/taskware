import { triggerScheduleNow } from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { handleError, ok } from "@/lib/api";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;
  try {
    const { id } = await context.params;
    const result = await triggerScheduleNow(id);
    return ok(result);
  } catch (err) {
    return handleError(err, "Failed to trigger schedule.");
  }
}
