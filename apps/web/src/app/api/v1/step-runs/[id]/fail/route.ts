import { failAgentStep, failStepBodySchema } from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { handleError, ok, parseBody } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;
  const parsed = await parseBody(request, failStepBodySchema);
  if (!parsed.ok) return parsed.response;
  try {
    const { id } = await context.params;
    const result = await failAgentStep(id, parsed.data);
    return ok(result);
  } catch (err) {
    return handleError(err, "Failed to report agent step failure.");
  }
}
