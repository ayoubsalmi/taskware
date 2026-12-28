import { claimNextAgentStep, claimStepBodySchema } from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { handleError, ok, parseBody } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;
  const parsed = await parseBody(request, claimStepBodySchema);
  if (!parsed.ok) return parsed.response;
  try {
    const step = await claimNextAgentStep(parsed.data);
    return ok({ claimed: Boolean(step), step });
  } catch (err) {
    return handleError(err, "Failed to claim next agent step.");
  }
}
