import { createApiKey, createApiKeyBodySchema, listApiKeys } from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { handleError, ok, parseBody } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireAuth(request, { requiredScope: "admin" });
  if (!auth.authorized) return auth.response!;
  const items = await listApiKeys();
  return ok({ apiKeys: items });
}

export async function POST(request: Request) {
  const auth = await requireAuth(request, { requiredScope: "admin" });
  if (!auth.authorized) return auth.response!;
  const parsed = await parseBody(request, createApiKeyBodySchema);
  if (!parsed.ok) return parsed.response;
  try {
    const created = await createApiKey(parsed.data);
    return ok(created, 201);
  } catch (err) {
    return handleError(err, "Failed to create API key.");
  }
}
