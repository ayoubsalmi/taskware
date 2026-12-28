import { Ajv } from "ajv";

const ajv = new Ajv({ allErrors: true, strict: false });

export interface SchemaValidationIssue {
  path: string;
  message: string;
  index?: number;
}

export class ValidationError extends Error {
  code = "SCHEMA_VALIDATION_ERROR";
  details: SchemaValidationIssue[];

  constructor(message: string, details: SchemaValidationIssue[] = []) {
    super(message);
    this.name = "ValidationError";
    this.details = details;
  }
}

export function isNonEmptySchema(
  schema: Record<string, unknown> | null | undefined
): schema is Record<string, unknown> {
  return Boolean(schema && typeof schema === "object" && Object.keys(schema).length > 0);
}

export function validateAgainstSchema(
  schema: Record<string, unknown> | null | undefined,
  data: unknown
): { valid: true } | { valid: false; errors: SchemaValidationIssue[] } {
  if (!isNonEmptySchema(schema)) {
    return { valid: true };
  }

  let validate;
  try {
    validate = ajv.compile(schema);
  } catch (err) {
    return {
      valid: false,
      errors: [
        {
          path: "$",
          message: `Invalid JSON Schema: ${err instanceof Error ? err.message : String(err)}`,
        },
      ],
    };
  }

  const ok = validate(data);
  if (ok) return { valid: true };

  const errors: SchemaValidationIssue[] = (validate.errors ?? []).map((e) => ({
    path: e.instancePath || "$",
    message: e.message || "Schema validation failed",
  }));
  return { valid: false, errors };
}

export function generateSampleFromSchema(
  schema: Record<string, unknown> | null | undefined
): Record<string, unknown> {
  if (!isNonEmptySchema(schema)) return {};
  const properties = schema.properties;
  if (!properties || typeof properties !== "object") return {};

  const sample: Record<string, unknown> = {};
  for (const [key, rawDef] of Object.entries(properties as Record<string, unknown>)) {
    const def = (rawDef && typeof rawDef === "object" ? rawDef : {}) as Record<string, unknown>;
    if ("default" in def) {
      sample[key] = def.default;
      continue;
    }
    if (Array.isArray(def.examples) && def.examples.length > 0) {
      sample[key] = def.examples[0];
      continue;
    }
    if (Array.isArray(def.enum) && def.enum.length > 0) {
      sample[key] = def.enum[0];
      continue;
    }
    switch (def.type) {
      case "string":
        sample[key] = key;
        break;
      case "number":
      case "integer":
        sample[key] = 0;
        break;
      case "boolean":
        sample[key] = false;
        break;
      case "array":
        sample[key] = [];
        break;
      case "object":
        sample[key] = generateSampleFromSchema(def);
        break;
      default:
        sample[key] = null;
    }
  }
  return sample;
}

export function extractJsonPath(data: unknown, path: string | null | undefined): unknown {
  const trimmed = (path || "").trim();
  if (!trimmed) return data;

  const tokens: Array<{ key?: string; index?: number }> = [];
  const segmentRe = /([^.[\]]+)|(\[(\d+)\])/g;
  let match: RegExpExecArray | null;
  while ((match = segmentRe.exec(trimmed)) !== null) {
    if (match[1] !== undefined) tokens.push({ key: match[1] });
    else if (match[3] !== undefined) tokens.push({ index: Number(match[3]) });
  }

  let current: unknown = data;
  for (const tok of tokens) {
    if (current === null || current === undefined) return undefined;
    if (tok.index !== undefined) {
      if (!Array.isArray(current)) return undefined;
      current = current[tok.index];
    } else if (tok.key !== undefined) {
      if (typeof current !== "object") return undefined;
      current = (current as Record<string, unknown>)[tok.key];
    }
  }
  return current;
}
