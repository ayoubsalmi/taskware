import { isAuthDisabled, requireAuth } from "@/lib/auth";
import { fail, ok } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (isAuthDisabled()) {
    return ok({
      authenticated: true,
      authDisabled: true,
      principal: { type: "disabled", label: "local-dev" },
    });
  }
  const auth = await requireAuth(request);
  if (!auth.authorized) {
    return fail("UNAUTHORIZED", "Not authenticated.", 401);
  }
  return ok({
    authenticated: true,
    authDisabled: false,
    principal: auth.principal,
  });
}
