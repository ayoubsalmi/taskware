import {
  changePasswordBodySchema,
  changeUserPassword,
  getPrimaryAdminUser,
} from "@taskware/core";
import { requireAuth, setSessionCookie } from "@/lib/auth";
import { fail, handleError, ok, parseBody } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = await requireAuth(request, { requiredScope: "admin" });
  if (!auth.authorized) return auth.response!;
  if (auth.principal?.type === "apikey") {
    return fail("FORBIDDEN", "Password changes require an interactive session.", 403);
  }

  const parsed = await parseBody(request, changePasswordBodySchema);
  if (!parsed.ok) return parsed.response;

  try {
    const userId = auth.principal?.userId ?? (await getPrimaryAdminUser()).id;
    const updated = await changeUserPassword(userId, parsed.data);
    const res = ok({
      updated: true,
      passwordChangedAt: updated.passwordChangedAt,
    });
    if (auth.principal?.type === "session") {
      setSessionCookie(res, updated);
    }
    return res;
  } catch (err) {
    return handleError(err, "Failed to change password.");
  }
}
