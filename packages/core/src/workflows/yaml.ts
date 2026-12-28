import YAML from "yaml";
import { createWorkflowBodySchema, type StructuredStep } from "../contracts/api-schemas.js";
import { validateWorkflowDag } from "../dag/graph.js";
import { ValidationError } from "../validation/json-schema.js";

export function parseWorkflowYaml(yamlText: string) {
  let raw: unknown;
  try {
    raw = YAML.parse(yamlText);
  } catch (err) {
    throw new ValidationError(
      `Invalid YAML syntax: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  const parsed = createWorkflowBodySchema.safeParse(raw);
  if (!parsed.success) {
    throw new ValidationError(
      "Workflow YAML failed schema validation.",
      parsed.error.issues.map((i) => ({
        path: i.path.join(".") || "$",
        message: i.message,
      }))
    );
  }

  validateWorkflowDag(parsed.data.steps);
  return parsed.data;
}

export function serializeWorkflowToYaml(workflow: {
  slug: string;
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  defaultNotifications?: Array<{ integrationId: string; events: string[] }>;
  isActive?: boolean;
  steps: StructuredStep[];
}): string {
  const cleanSteps = workflow.steps.map((s) => {
    const out: Record<string, unknown> = {
      stepKey: s.stepKey,
      name: s.name,
      executorType: s.executorType,
    };
    if (s.dependsOn !== null && s.dependsOn !== undefined) {
      out.dependsOn = s.dependsOn;
    }
    if (s.runIf) {
      out.runIf = s.runIf;
    }
    if (s.executorType === "agent") {
      out.instructions = s.instructions;
      if (s.request?.bodyMode === "template" && s.request.body != null) {
        out.request = {
          bodyMode: "template",
          body: s.request.body,
        };
      }
    } else {
      out.request = {
        method: s.request.method,
        url: s.request.url,
        ...(s.request.query && Object.keys(s.request.query).length > 0 ? { query: s.request.query } : {}),
        ...(s.request.headers && Object.keys(s.request.headers).length > 0 ? { headers: s.request.headers } : {}),
        bodyMode: s.request.bodyMode,
        ...(s.request.body != null ? { body: s.request.body } : {}),
      };
    }
    out.retryPolicy = s.retryPolicy;
    if (s.contract && (Object.keys(s.contract.outputSchema ?? {}).length > 0 || s.contract.outputExtractPath)) {
      out.contract = s.contract;
    }
    return out;
  });

  const doc: Record<string, unknown> = {
    slug: workflow.slug,
    name: workflow.name,
    ...(workflow.description ? { description: workflow.description } : {}),
    ...(workflow.inputSchema && Object.keys(workflow.inputSchema).length > 0
      ? { inputSchema: workflow.inputSchema }
      : {}),
    ...(workflow.defaultNotifications && workflow.defaultNotifications.length > 0
      ? { defaultNotifications: workflow.defaultNotifications }
      : {}),
    isActive: workflow.isActive !== false,
    steps: cleanSteps,
  };

  return YAML.stringify(doc, { lineWidth: 100 });
}
