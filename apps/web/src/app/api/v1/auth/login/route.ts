import { NextResponse } from "next/server";
import { authenticateUser, loginBodySchema } from "@taskware/core";
import { setSessionCookie } from "@/lib/auth";
import { fail, ok, parseBody } from "@/lib/api";
import { checkRateLimit, clearRateLimit, getClientIp, recordFailure } from "@/lib/rate-limit";

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const limit = checkRateLimit(ip);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: {
          code: "RATE_LIMITED",
          message: `Too many failed login attempts. Try again in ${limit.retryAfterSec}s.`,
        },
      },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfterSec) },
      }
    );
  }

  const parsed = await parseBody(request, loginBodySchema);
  if (!parsed.ok) return parsed.response;

  try {
    const user = await authenticateUser(parsed.data.email, parsed.data.password);
    if (!user) {
      recordFailure(ip);
      return fail("UNAUTHORIZED", "Invalid email or password.", 401);
    }

    clearRateLimit(ip);
    const res = ok({ user, email: user.email });
    setSessionCookie(res, user);
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Authentication configuration error.";
    return fail("CONFIG_ERROR", msg, 503);
  }
}
