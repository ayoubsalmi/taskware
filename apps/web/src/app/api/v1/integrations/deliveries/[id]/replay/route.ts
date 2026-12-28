import { replayIntegrationDelivery } from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { fail, handleError, ok } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request, { requiredScope: "admin" });
  if (!auth.authorized) return auth.response!;
  try {
    const { id } = await context.params;
    const delivery = await replayIntegrationDelivery(id);
    if (!delivery) return fail("NOT_FOUND", "Delivery not found.", 404);
    return ok({ delivery });
  } catch (err) {
    return handleError(err, "Failed to replay delivery.");
  }
}
