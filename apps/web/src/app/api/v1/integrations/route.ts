import {
  createIntegration,
  createIntegrationBodySchema,
  listIntegrations,
  listIntegrationTypes,
} from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { handleError, ok, parseBody } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;
  const items = await listIntegrations();
  return ok({ integrations: items, types: listIntegrationTypes() });
}

export async function POST(request: Request) {
  const auth = await requireAuth(request, { requiredScope: "admin" });
  if (!auth.authorized) return auth.response!;
  const parsed = await parseBody(request, createIntegrationBodySchema);
  if (!parsed.ok) return parsed.response;
  try {
    const created = await createIntegration(parsed.data);
    return ok({ integration: created }, 201);
  } catch (err) {
    return handleError(err, "Failed to create integration.");
  }
}
