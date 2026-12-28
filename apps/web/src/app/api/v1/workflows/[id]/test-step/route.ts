import { getWorkflow, testStepBodySchema, testWorkflowStep } from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { fail, handleError, ok, parseBody } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request, { requiredScope: "admin" });
  if (!auth.authorized) return auth.response!;

  const parsed = await parseBody(request, testStepBodySchema);
  if (!parsed.ok) return parsed.response;

  try {
    const { id } = await context.params;
    const wf = await getWorkflow(id);
    if (!wf) return fail("NOT_FOUND", "Workflow not found.", 404);

    const result = await testWorkflowStep({
      workflowId: wf.id,
      step: parsed.data.step as Parameters<typeof testWorkflowStep>[0]["step"],
      sampleInput: parsed.data.sampleInput,
      samplePrev: parsed.data.samplePrev,
      sampleSteps: parsed.data.sampleSteps,
      executeLive: parsed.data.executeLive,
    });
    return ok(result);
  } catch (err) {
    return handleError(err, "Failed to test step.");
  }
}
