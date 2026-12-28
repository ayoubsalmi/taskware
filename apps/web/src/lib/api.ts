import { NextResponse } from "next/server";
import type { z } from "zod";
import { ValidationError } from "@taskware/core";

export function ok<T>(data: T, status: number = 200, meta?: Record<string, unknown>) {
  return NextResponse.json(
    meta ? { data, meta } : { data },
    { status }
  );
}

export function fail(
  code: string,
  message: string,
  status: number = 400,
  details?: unknown
) {
  return NextResponse.json(
    {
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
    },
    { status }
  );
}

const MAX_JSON_BODY_BYTES = 5 * 1024 * 1024;

export async function parseBody<T>(
  request: Request,
  schema: z.ZodType<T>
): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }> {
  const contentLength = Number(request.headers.get("content-length") || "0");
  if (contentLength > MAX_JSON_BODY_BYTES) {
    return {
      ok: false,
      response: fail(
        "PAYLOAD_TOO_LARGE",
        `Request body exceeds ${MAX_JSON_BODY_BYTES} bytes.`,
        413
      ),
    };
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return {
      ok: false,
      response: fail("INVALID_JSON", "Request body must be valid JSON.", 400),
    };
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      response: fail(
        "VALIDATION_ERROR",
        "Request body failed validation.",
        400,
        parsed.error.issues.map((i) => ({
          path: i.path.join(".") || "$",
          message: i.message,
        }))
      ),
    };
  }
  return { ok: true, data: parsed.data };
}

export function handleError(err: unknown, fallbackMessage: string) {
  if (err instanceof ValidationError) {
    return fail(err.code, err.message, 400, err.details);
  }
  return fail(
    "BAD_REQUEST",
    err instanceof Error ? err.message : fallbackMessage,
    400
  );
}
