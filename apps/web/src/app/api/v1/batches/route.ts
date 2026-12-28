import { createBatch, createBatchBodySchema, listBatches } from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { handleError, ok, parseBody } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;
  const url = new URL(request.url);
  const status = url.searchParams.get("status") || "ALL";
  const items = await listBatches({ status });
  return ok({ batches: items });
}

export async function POST(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;
  const parsed = await parseBody(request, createBatchBodySchema);
  if (!parsed.ok) return parsed.response;
  try {
    const batch = await createBatch({
      workflowIdOrSlug: parsed.data.workflow,
      name: parsed.data.name,
      inputs: parsed.data.inputs,
      concurrency: parsed.data.concurrency,
      notifications: parsed.data.notifications,
      triggerSource: "API",
    });
    return ok({ batch }, 201);
  } catch (err) {
    return handleError(err, "Failed to create batch.");
  }
}
