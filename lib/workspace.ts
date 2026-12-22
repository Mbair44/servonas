import { notFound, redirect } from "next/navigation";
import { getSupabaseAdmin } from "./supabaseAdmin";
import { createSupabaseServerClient } from "./supabaseServer";
import { isServonasPlatformAdmin, platformAdminRole } from "./platformAccess";
import { assertCanAccess, getCapabilityAccess, getEntitlementSummary } from "./entitlements/service";
import type { CapabilityCode } from "./entitlements/catalog";
import { EntitlementAccessError, entitlementAccessMessage } from "./entitlements/errors";
import { cache } from "react";
export const requireWorkspace = cache(async function requireWorkspace(slug: string, options: { suppressPlatformAdminAudit?: boolean } = {}) {
  const sessionSupabase = await createSupabaseServerClient();
  const { data: { user } } = await sessionSupabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/app/${slug}`)}`);
  const isPlatformAdmin = await isServonasPlatformAdmin(user);
  const supabase = isPlatformAdmin ? getSupabaseAdmin() : sessionSupabase;
  if (!supabase) throw new Error("Platform administration is unavailable.");
  const { data: business, error } = await supabase.from("businesses").select("*").eq("slug", slug).eq("is_deleted",false).maybeSingle();
  if (error) throw new Error(`Unable to load workspace: ${error.message}`);
  if (!business) notFound();
  if (isPlatformAdmin) {
    if (!options.suppressPlatformAdminAudit) console.info("Servonas platform administrator accessed business workspace", {
      actorUserId: user.id,
      businessId: business.id,
      businessSlug: slug,
    });
    const entitlementSummary = await getEntitlementSummary(supabase, business.id);
    return { supabase, user, business, role: platformAdminRole, isPlatformAdmin: true, entitlementSummary };
  }
  const accessSummary = await getEntitlementSummary(sessionSupabase, business.id);
  if (accessSummary.suspended) redirect("/access-suspended");
  if (business.owner_user_id === user.id) {
    const { data: ownerMembership } = await supabase.from("business_members").select("role")
      .eq("business_id", business.id).eq("user_id", user.id).maybeSingle();
    if (ownerMembership?.role !== "owner") {
      console.warn("Business owner membership role is inconsistent", {
        actorUserId: user.id,
        businessId: business.id,
        membershipRole: ownerMembership?.role ?? null,
      });
      const admin = getSupabaseAdmin();
      if (!admin) throw new Error("Business owner membership repair is unavailable.");
      const { error: repairError } = await admin.from("business_members").upsert({
        business_id: business.id,
        user_id: user.id,
        role: "owner",
      }, { onConflict: "business_id,user_id" });
      if (repairError) {
        console.error("Business owner membership repair failed", {
          code: repairError.code,
          actorUserId: user.id,
          businessId: business.id,
        });
        throw new Error("Business owner permissions could not be repaired.");
      }
      console.info("Business owner membership role repaired", {
        actorUserId: user.id,
        businessId: business.id,
      });
    }
    const entitlementSummary = accessSummary;
    return { supabase, user, business, role: "owner", isPlatformAdmin: false, entitlementSummary };
  }
  const { data: membership, error: membershipError } = await supabase.from("business_members").select("role").eq("business_id", business.id).eq("user_id", user.id).maybeSingle();
  if (membershipError) throw new Error(`Unable to verify workspace access: ${membershipError.message}`);
  if (!membership) notFound();
  const entitlementSummary = accessSummary;
  return { supabase, user, business, role: membership.role as string, isPlatformAdmin: false, entitlementSummary };
});

export async function requireWorkspaceCapability(slug: string, capability: CapabilityCode) {
  const context = await requireWorkspace(slug);
  if (!context.isPlatformAdmin) {
    try {
      await assertCanAccess(context.supabase, context.business.id, capability);
    } catch (error) {
      if (error instanceof EntitlementAccessError) {
        redirect(`/app/${encodeURIComponent(slug)}/settings?error=${encodeURIComponent(entitlementAccessMessage(error.access))}#plan-access`);
      }
      throw error;
    }
  }
  return context;
}

// Website editing is included in Starter. Preserve access for older plans that
// explicitly included onboarding, using the same membership and role checks.
export async function requireWorkspaceWebsiteAccess(slug: string) {
  const context = await requireWorkspace(slug);
  if (context.isPlatformAdmin) return context;
  const website=await getCapabilityAccess(context.supabase,context.business.id,"website_builder");
  if (website.allowed) return context;
  const onboarding=await getCapabilityAccess(context.supabase,context.business.id,"business_onboarding");
  if (onboarding.allowed) return context;
  return requireWorkspaceCapability(slug, "website_builder");
}
