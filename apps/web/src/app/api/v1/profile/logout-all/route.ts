import { getPrimaryAdminUser, revokeAllUserSessions } from "@taskware/core";
import { requireAuth, SESSION_COOKIE_NAME } from "@/lib/auth";
import { fail, handleError, ok } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = await requireAuth(request, { requiredScope: "admin" });
  if (!auth.authorized) return auth.response!;
  if (auth.principal?.type === "apikey") {
    return fail("FORBIDDEN", "Session revocation requires an interactive session.", 403);
  }

  try {
    const userId = auth.principal?.userId ?? (await getPrimaryAdminUser()).id;
    await revokeAllUserSessions(userId);
    const res = ok({ revoked: true });
    res.cookies.set(SESSION_COOKIE_NAME, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
    });
    return res;
  } catch (err) {
    return handleError(err, "Failed to revoke sessions.");
  }
}
