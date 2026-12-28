import { NextResponse } from "next/server";
import { getWorkflow, serializeWorkflowToYaml } from "@taskware/core";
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
  const wf = await getWorkflow(id);
  if (!wf) return fail("NOT_FOUND", "Workflow not found.", 404);

  const yaml = serializeWorkflowToYaml(wf);
  const url = new URL(request.url);
  if (url.searchParams.get("format") === "json") {
    return ok({ slug: wf.slug, yaml });
  }

  return new NextResponse(yaml, {
    status: 200,
    headers: {
      "Content-Type": "text/yaml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${wf.slug}.yaml"`,
    },
  });
}
