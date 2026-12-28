import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  getUserById,
  signSessionToken,
  verifyApiKey,
  verifySessionToken,
} from "@taskware/core";

export const SESSION_COOKIE_NAME = "tw_session";
export type AuthScope = "run" | "mcp" | "admin";

export function isAuthDisabled(): boolean {
  return process.env.AUTH_DISABLED === "true";
}

export function setSessionCookie(
  res: NextResponse,
  user: { id: string; email: string; tokenVersion: number }
) {
  const token = signSessionToken({
    uid: user.id,
    email: user.email,
    tv: user.tokenVersion,
  });
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

function unauthorized(message: string) {
  return NextResponse.json(
    { error: { code: "UNAUTHORIZED", message } },
    { status: 401 }
  );
}

function forbidden(message: string) {
  return NextResponse.json(
    { error: { code: "FORBIDDEN", message } },
    { status: 403 }
  );
}

export async function requireAuth(
  request?: Request,
  options?: { requiredScope?: AuthScope }
): Promise<{
  authorized: boolean;
  principal?: {
    type: "session" | "apikey" | "disabled";
    label: string;
    userId?: string;
    email?: string;
    scopes: string[];
  };
  response?: NextResponse;
}> {
  if (isAuthDisabled()) {
    return {
      authorized: true,
      principal: { type: "disabled", label: "local-dev", scopes: ["run", "mcp", "admin"] },
    };
  }

  const requiredScope = options?.requiredScope ?? "run";

  if (request) {
    const xApiKey = request.headers.get("x-api-key");
    const authHeader = request.headers.get("authorization");
    let rawKey = xApiKey?.trim() || "";
    if (!rawKey && authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
      rawKey = authHeader.slice(7).trim();
    }
    if (rawKey) {
      const apiKey = await verifyApiKey(rawKey);
      if (apiKey) {
        const scopes = apiKey.scopes ?? [];
        if (!scopes.includes("admin") && !scopes.includes(requiredScope)) {
          return {
            authorized: false,
            response: forbidden(`API key lacks required scope "${requiredScope}".`),
          };
        }
        return {
          authorized: true,
          principal: { type: "apikey", label: apiKey.name, scopes },
        };
      }
      return {
        authorized: false,
        response: unauthorized("Invalid API key."),
      };
    }
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const session = verifySessionToken(token);
  if (session && session.uid && typeof session.tv === "number") {
    const user = await getUserById(session.uid);
    if (!user || user.tokenVersion !== session.tv) {
      return {
        authorized: false,
        response: unauthorized("Session has expired or been revoked. Please sign in again."),
      };
    }
    return {
      authorized: true,
      principal: {
        type: "session",
        userId: user.id,
        email: user.email,
        label: user.displayName || user.email,
        scopes: ["run", "mcp", "admin"],
      },
    };
  }

  return {
    authorized: false,
    response: unauthorized("Sign in or provide a valid API key."),
  };
}
