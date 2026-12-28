import { listBatches, listTasks, listWorkflows } from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { ok } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;

  const [workflows, batches, tasks] = await Promise.all([
    listWorkflows(),
    listBatches({ limit: 8 }),
    listTasks({ limit: 200 }),
  ]);

  const stats = {
    totalWorkflows: workflows.length,
    running: tasks.filter((t) => t.status === "RUNNING").length,
    pending: tasks.filter((t) => t.status === "PENDING").length,
    completed: tasks.filter((t) => t.status === "COMPLETED").length,
    failed: tasks.filter((t) => t.status === "FAILED").length,
  };

  const recentFailures = tasks.filter((t) => t.status === "FAILED").slice(0, 6);

  return ok({ stats, batches, recentFailures });
}
