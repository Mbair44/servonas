import {createSupabaseServerClient} from "./supabaseServer";
import {isServonasPlatformAdmin} from "./platformAccess";

// Use before any platform-wide service-role operation.
export async function hasPlatformAdminSession(): Promise<boolean> {
  try {
    const session=await createSupabaseServerClient();
    const {data:{user},error}=await session.auth.getUser();
    return !error && await isServonasPlatformAdmin(user);
  } catch {
    return false;
  }
}
