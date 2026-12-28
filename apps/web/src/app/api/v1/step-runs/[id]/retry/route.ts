import { retryStep, retryStepBodySchema } from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { handleError, ok, parseBody } from "@/lib/api";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;
  const parsed = await parseBody(request, retryStepBodySchema);
  if (!parsed.ok) return parsed.response;
  try {
    const { id } = await context.params;
    const result = await retryStep(id, parsed.data.inputOverride);
    return ok(result);
  } catch (err) {
    return handleError(err, "Failed to retry step.");
  }
}
