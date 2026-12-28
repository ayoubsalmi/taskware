import { createWorkflow, createWorkflowBodySchema, listWorkflows } from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { handleError, ok, parseBody } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;
  const items = await listWorkflows();
  return ok({ workflows: items });
}

export async function POST(request: Request) {
  const auth = await requireAuth(request, { requiredScope: "admin" });
  if (!auth.authorized) return auth.response!;
  const parsed = await parseBody(request, createWorkflowBodySchema);
  if (!parsed.ok) return parsed.response;
  try {
    const created = await createWorkflow(parsed.data);
    return ok({ workflow: created }, 201);
  } catch (err) {
    return handleError(err, "Failed to create workflow.");
  }
}
