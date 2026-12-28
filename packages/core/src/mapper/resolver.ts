import { redactSecrets } from "../crypto/secrets.js";

export interface MapperContext {
  input: Record<string, unknown>;
  prev: unknown;
  steps: Record<
    string,
    {
      output: unknown;
      httpStatus: number | null;
    }
  >;
  secrets: Record<string, string>;
  meta: {
    taskId: string;
    batchId: string | null;
    workflowId: string;
    attempt: number;
  };
}

const SINGLE_PLACEHOLDER_RE = /^\{\{([\s\S]+?)\}\}$/;
const INTERPOLATION_RE = /\{\{([\s\S]+?)\}\}/g;

function parseLiteral(raw: string): { ok: true; value: unknown } | { ok: false } {
  const trimmed = raw.trim();
  if (trimmed === "true") return { ok: true, value: true };
  if (trimmed === "false") return { ok: true, value: false };
  if (trimmed === "null") return { ok: true, value: null };
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return { ok: true, value: trimmed.slice(1, -1) };
  }
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    return { ok: true, value: Number(trimmed) };
  }
  return { ok: false };
}

function splitTopLevel(input: string, delimiter: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quote: string | null = null;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      current += ch;
      if (ch === quote && input[i - 1] !== "\\") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (input.startsWith(delimiter, i)) {
      parts.push(current);
      current = "";
      i += delimiter.length - 1;
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

function lookupPath(
  pathExpr: string,
  ctx: MapperContext,
  usedSecrets: Set<string>
): unknown {
  const trimmed = pathExpr.trim();
  if (!trimmed) return undefined;

  // Tokenize segments: foo.bar[0].baz[].link
  const tokens: Array<{ key?: string; index?: number; pluck?: boolean }> = [];
  const segmentRe = /([^.[\]]+)|(\[\])|(\[(\d+)\])/g;
  let match: RegExpExecArray | null;
  while ((match = segmentRe.exec(trimmed)) !== null) {
    if (match[1] !== undefined) {
      tokens.push({ key: match[1] });
    } else if (match[2] !== undefined) {
      tokens.push({ pluck: true });
    } else if (match[4] !== undefined) {
      tokens.push({ index: Number(match[4]) });
    }
  }

  if (tokens.length === 0 || !tokens[0].key) return undefined;

  const isSecretAccess = tokens[0].key === "secrets";

  function descend(current: unknown, idx: number): unknown {
    if (idx >= tokens.length) return current;
    if (current === null || current === undefined) return undefined;

    const tok = tokens[idx];
    if (tok.pluck) {
      if (!Array.isArray(current)) return [];
      return current
        .map((item) => descend(item, idx + 1))
        .filter((v) => v !== undefined);
    }
    if (tok.index !== undefined) {
      if (!Array.isArray(current)) return undefined;
      return descend(current[tok.index], idx + 1);
    }
    if (tok.key !== undefined) {
      if (typeof current !== "object") return undefined;
      const next = (current as Record<string, unknown>)[tok.key];
      return descend(next, idx + 1);
    }
    return undefined;
  }

  const root = ctx as unknown as Record<string, unknown>;
  const resolved = descend(root, 0);

  if (isSecretAccess && typeof resolved === "string" && resolved.length > 0) {
    usedSecrets.add(resolved);
  }
  return resolved;
}

function applyPipe(value: unknown, pipeExpr: string): unknown {
  const trimmed = pipeExpr.trim();
  if (trimmed === "urlencode") {
    return encodeURIComponent(value === null || value === undefined ? "" : String(value));
  }
  if (trimmed === "json") {
    return JSON.stringify(value ?? null);
  }
  if (trimmed === "string") {
    return value === null || value === undefined ? "" : String(value);
  }
  if (trimmed === "number") {
    const n = Number(value);
    return Number.isNaN(n) ? 0 : n;
  }
  const joinMatch = trimmed.match(/^join\((['"])(.*)\1\)$/);
  if (joinMatch) {
    const sep = joinMatch[2];
    return Array.isArray(value) ? value.join(sep) : value === null || value === undefined ? "" : String(value);
  }
  return value;
}

export function resolveExpression(
  expr: string,
  ctx: MapperContext,
  usedSecrets: Set<string> = new Set()
): unknown {
  const pipeParts = splitTopLevel(expr, "|");
  const coreExpr = pipeParts[0];
  const pipes = pipeParts.slice(1);

  const fallbackParts = splitTopLevel(coreExpr, "??");
  let value: unknown = undefined;

  for (const part of fallbackParts) {
    const literal = parseLiteral(part);
    const candidate = literal.ok ? literal.value : lookupPath(part, ctx, usedSecrets);
    if (candidate !== undefined && candidate !== null && candidate !== "") {
      value = candidate;
      break;
    }
    if (literal.ok && (literal.value === false || literal.value === 0 || literal.value === null)) {
      value = literal.value;
    }
  }

  for (const p of pipes) {
    value = applyPipe(value, p);
  }

  return value;
}

export function resolveTemplate(
  template: unknown,
  ctx: MapperContext,
  usedSecrets: Set<string> = new Set()
): { value: unknown; usedSecrets: Set<string> } {
  function walk(node: unknown): unknown {
    if (typeof node === "string") {
      const exact = node.match(SINGLE_PLACEHOLDER_RE);
      if (exact) {
        return resolveExpression(exact[1], ctx, usedSecrets);
      }
      if (!node.includes("{{")) return node;
      return node.replace(INTERPOLATION_RE, (_, expr: string) => {
        const val = resolveExpression(expr, ctx, usedSecrets);
        if (val === null || val === undefined) return "";
        return typeof val === "object" ? JSON.stringify(val) : String(val);
      });
    }
    if (Array.isArray(node)) {
      return node.map(walk);
    }
    if (node && typeof node === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        out[k] = walk(v);
      }
      return out;
    }
    return node;
  }

  return { value: walk(template), usedSecrets };
}

export interface StepDefinitionLike {
  method: string;
  urlTemplate: string;
  queryTemplate?: Record<string, string>;
  headersTemplate: Record<string, string>;
  mappingMode: string;
  bodyTemplate?: unknown;
}

export interface ResolvedStepRequest {
  url: string;
  method: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  body: unknown;
  redactedSnapshot: {
    url: string;
    method: string;
    query: Record<string, string>;
    headers: Record<string, string>;
    body: unknown;
  };
  usedSecrets: Set<string>;
}

export function resolveStepRequest(
  step: StepDefinitionLike,
  ctx: MapperContext
): ResolvedStepRequest {
  const usedSecrets = new Set<string>();
  let url = String(resolveTemplate(step.urlTemplate, ctx, usedSecrets).value ?? "");
  const method = (step.method || "POST").toUpperCase();

  const resolvedQuery: Record<string, string> = {};
  for (const [k, v] of Object.entries(step.queryTemplate || {})) {
    const res = resolveTemplate(v, ctx, usedSecrets).value;
    if (res !== undefined && res !== null && res !== "") {
      resolvedQuery[k] = String(res);
    }
  }
  if (Object.keys(resolvedQuery).length > 0 && url) {
    try {
      const parsed = new URL(url);
      for (const [k, v] of Object.entries(resolvedQuery)) {
        parsed.searchParams.set(k, v);
      }
      url = parsed.toString();
    } catch {
      const qs = new URLSearchParams(resolvedQuery).toString();
      url += (url.includes("?") ? "&" : "?") + qs;
    }
  }

  const resolvedHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(step.headersTemplate || {})) {
    const res = resolveTemplate(v, ctx, usedSecrets).value;
    if (res !== undefined && res !== null && res !== "") {
      resolvedHeaders[k] = String(res);
    }
  }

  const hasBody = method !== "GET" && method !== "HEAD";
  let body: unknown = undefined;
  if (hasBody) {
    if (step.mappingMode === "template" && step.bodyTemplate !== undefined && step.bodyTemplate !== null) {
      body = resolveTemplate(step.bodyTemplate, ctx, usedSecrets).value;
    } else {
      body = ctx.prev;
    }
    if (!Object.keys(resolvedHeaders).some((k) => k.toLowerCase() === "content-type")) {
      resolvedHeaders["Content-Type"] = "application/json";
    }
  }

  const snapshot = {
    url,
    method,
    query: resolvedQuery,
    headers: resolvedHeaders,
    body: body ?? null,
  };

  return {
    url,
    method,
    query: resolvedQuery,
    headers: resolvedHeaders,
    body,
    redactedSnapshot: redactSecrets(snapshot, usedSecrets),
    usedSecrets,
  };
}
