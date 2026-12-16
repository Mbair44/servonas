export const platformAdminRole = "platform_admin";

type AuthUser = { id?: string; email_confirmed_at?: string | null } | null | undefined;
type Session = {
  auth: { getUser: () => PromiseLike<{data: {user: AuthUser}; error?: unknown}> };
  rpc: (name: "platform_admin_entitlement_verified") => PromiseLike<{data: unknown; error?: unknown}>;
};

// The session must come from the server's Supabase client. Never accept a
// client-supplied entitlement or user metadata as authorization evidence.
export async function verifyPlatformAdmin(user: AuthUser, session: Session): Promise<boolean> {
  if (!user?.id || !user.email_confirmed_at) return false;
  try {
    const current = await session.auth.getUser();
    if (current.error || current.data.user?.id !== user.id || !current.data.user.email_confirmed_at) return false;
    const result = await session.rpc("platform_admin_entitlement_verified");
    return !result.error && result.data === true;
  } catch {
    return false;
  }
}

export async function isServonasPlatformAdmin(user: AuthUser): Promise<boolean> {
  if (!user?.id || !user.email_confirmed_at) return false;
  try {
    const {createSupabaseServerClient} = await import("./supabaseServer");
    return await verifyPlatformAdmin(user, await createSupabaseServerClient());
  } catch {
    return false;
  }
}
