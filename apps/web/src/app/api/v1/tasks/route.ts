import { createTask, createTaskBodySchema, listTasks } from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { handleError, ok, parseBody } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;
  const url = new URL(request.url);
  const status = url.searchParams.get("status") || "ALL";
  const workflowId = url.searchParams.get("workflowId") || undefined;
  const batchId = url.searchParams.get("batchId") || undefined;
  const items = await listTasks({ status, workflowId, batchId });
  return ok({ tasks: items });
}

export async function POST(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;
  const parsed = await parseBody(request, createTaskBodySchema);
  if (!parsed.ok) return parsed.response;
  try {
    const created = await createTask({
      workflowIdOrSlug: parsed.data.workflow,
      inputData: parsed.data.input,
      triggerSource: "UI",
      autoResume: parsed.data.autoResume,
      notifications: parsed.data.notifications,
    });
    return ok(created, 201);
  } catch (err) {
    return handleError(err, "Failed to create task.");
  }
}
