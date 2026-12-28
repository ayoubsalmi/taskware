import { listSecrets, upsertSecret, upsertSecretBodySchema } from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { handleError, ok, parseBody } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireAuth(request, { requiredScope: "admin" });
  if (!auth.authorized) return auth.response!;
  const items = await listSecrets();
  return ok({ secrets: items });
}

export async function POST(request: Request) {
  const auth = await requireAuth(request, { requiredScope: "admin" });
  if (!auth.authorized) return auth.response!;
  const parsed = await parseBody(request, upsertSecretBodySchema);
  if (!parsed.ok) return parsed.response;
  try {
    const secret = await upsertSecret(parsed.data);
    return ok({ secret }, 201);
  } catch (err) {
    return handleError(err, "Failed to save secret.");
  }
}
