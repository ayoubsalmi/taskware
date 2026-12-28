import { getTaskDetails } from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { fail, ok } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;
  const { id } = await context.params;
  const url = new URL(request.url);
  const includePayloads = url.searchParams.get("includePayloads") !== "false";
  const details = await getTaskDetails(id, { includePayloads });
  if (!details) return fail("NOT_FOUND", "Task not found.", 404);
  return ok({ task: details });
}
