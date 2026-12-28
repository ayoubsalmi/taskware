import {
  importWorkflowFromYaml,
  importWorkflowYamlBodySchema,
} from "@taskware/core";
import { requireAuth } from "@/lib/auth";
import { fail, handleError, ok, parseBody } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = await requireAuth(request, { requiredScope: "admin" });
  if (!auth.authorized) return auth.response!;

  const contentType = request.headers.get("content-type") || "";
  let yamlText = "";
  let upsert = true;

  if (contentType.includes("yaml") || contentType.includes("text/plain")) {
    yamlText = await request.text();
    if (!yamlText.trim()) {
      return fail("VALIDATION_ERROR", "YAML body cannot be empty.", 400);
    }
  } else {
    const parsed = await parseBody(request, importWorkflowYamlBodySchema);
    if (!parsed.ok) return parsed.response;
    yamlText = parsed.data.yaml;
    upsert = parsed.data.upsert ?? true;
  }

  try {
    const workflow = await importWorkflowFromYaml(yamlText, { upsert });
    return ok({ workflow }, 201);
  } catch (err) {
    return handleError(err, "Failed to import workflow YAML.");
  }
}
