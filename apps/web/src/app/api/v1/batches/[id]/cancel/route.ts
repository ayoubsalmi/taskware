import { cancelBatch } from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { ok } from "@/lib/api";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;
  const { id } = await context.params;
  return ok(await cancelBatch(id));
}
