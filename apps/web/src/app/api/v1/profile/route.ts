import {
  getPrimaryAdminUser,
  getUserById,
  updateProfileBodySchema,
  updateUserProfile,
} from "@taskware/core";
import { requireAuth, setSessionCookie } from "@/lib/auth";
import { fail, handleError, ok, parseBody } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireAuth(request, { requiredScope: "admin" });
  if (!auth.authorized) return auth.response!;

  const user = auth.principal?.userId
    ? await getUserById(auth.principal.userId)
    : await getPrimaryAdminUser();
  if (!user) return fail("NOT_FOUND", "User not found.", 404);
  return ok({ user });
}

export async function PATCH(request: Request) {
  const auth = await requireAuth(request, { requiredScope: "admin" });
  if (!auth.authorized) return auth.response!;
  if (auth.principal?.type === "apikey") {
    return fail("FORBIDDEN", "Profile updates require an interactive session.", 403);
  }

  const parsed = await parseBody(request, updateProfileBodySchema);
  if (!parsed.ok) return parsed.response;

  try {
    const targetUser = auth.principal?.userId
      ? await getUserById(auth.principal.userId)
      : await getPrimaryAdminUser();
    if (!targetUser) return fail("NOT_FOUND", "User not found.", 404);

    const updated = await updateUserProfile(targetUser.id, parsed.data);
    const res = ok({ user: updated });
    if (auth.principal?.type === "session") {
      setSessionCookie(res, updated);
    }
    return res;
  } catch (err) {
    return handleError(err, "Failed to update profile.");
  }
}
