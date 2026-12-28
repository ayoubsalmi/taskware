import { listIntegrationDeliveries } from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { ok } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;
  const url = new URL(request.url);
  const integrationId = url.searchParams.get("integrationId") || undefined;
  const items = await listIntegrationDeliveries({ integrationId });
  return ok({ deliveries: items });
}
