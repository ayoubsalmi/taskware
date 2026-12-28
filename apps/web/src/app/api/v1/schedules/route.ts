import { createSchedule, createScheduleBodySchema, listSchedules } from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { handleError, ok, parseBody } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;
  const items = await listSchedules();
  return ok({ schedules: items });
}

export async function POST(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;
  const parsed = await parseBody(request, createScheduleBodySchema);
  if (!parsed.ok) return parsed.response;
  try {
    const created = await createSchedule({
      workflowIdOrSlug: parsed.data.workflow,
      batchId: parsed.data.batchId,
      name: parsed.data.name,
      cronExpression: parsed.data.cronExpression,
      inputs: parsed.data.inputs,
      concurrency: parsed.data.concurrency,
      isActive: parsed.data.isActive,
      notifications: parsed.data.notifications,
    });
    return ok({ schedule: created }, 201);
  } catch (err) {
    return handleError(err, "Failed to create schedule.");
  }
}
