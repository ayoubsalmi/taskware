import { NextResponse } from "next/server";
import {
  createTask,
  getTaskDetails,
  getWorkflow,
  runWorkflowBodySchema,
} from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { fail, handleError, ok, parseBody } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;
  const { id } = await context.params;
  const wf = await getWorkflow(id);
  if (!wf) return fail("NOT_FOUND", "Workflow not found.", 404);
  return ok({
    workflowId: wf.id,
    slug: wf.slug,
    name: wf.name,
    description: wf.description,
    inputSchema: wf.inputSchema,
    usage: {
      method: "POST",
      endpoint: `/api/v1/workflows/${wf.slug}/run`,
      body: { input: {}, autoResume: true, waitForResult: false },
    },
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;

  const parsed = await parseBody(request, runWorkflowBodySchema);
  if (!parsed.ok) return parsed.response;

  try {
    const { id } = await context.params;
    const { input, autoResume, waitForResult, waitTimeoutSec, notifications } = parsed.data;
    const created = await createTask({
      workflowIdOrSlug: id,
      inputData: input,
      triggerSource: "API",
      autoResume,
      notifications,
    });

    if (!waitForResult) {
      return ok(created, 202);
    }

    const deadline = Date.now() + (waitTimeoutSec ?? 60) * 1000;
    while (Date.now() < deadline) {
      const details = await getTaskDetails(created.taskId, { includePayloads: true });
      if (
        details &&
        (details.status === "COMPLETED" ||
          details.status === "FAILED" ||
          details.status === "CANCELLED")
      ) {
        const lastStep = details.steps[details.steps.length - 1];
        return NextResponse.json(
          {
            data: {
              ...created,
              status: details.status,
              errorSummary: details.errorSummary,
              output: lastStep?.outputData ?? null,
            },
          },
          { status: details.status === "COMPLETED" ? 200 : 500 }
        );
      }
      await new Promise((r) => setTimeout(r, 800));
    }

    return ok({ ...created, timedOutWaiting: true }, 202);
  } catch (err) {
    return handleError(err, "Failed to run workflow.");
  }
}
