import { notFound, redirect } from "next/navigation";
import { getSupabaseAdmin } from "./supabaseAdmin";
import { createSupabaseServerClient } from "./supabaseServer";
import { isServonasPlatformAdmin, platformAdminRole } from "./platformAccess";
import { assertCanAccess, getEntitlementSummary } from "./entitlements/service";
import type { CapabilityCode } from "./entitlements/catalog";
import { evaluateCapability } from "./entitlements/evaluate";
import { EntitlementAccessError, entitlementAccessMessage } from "./entitlements/errors";
import { cache } from "react";
export const requireWorkspace = cache(async function requireWorkspace(slug: string, options: { suppressPlatformAdminAudit?: boolean } = {}) {
  const sessionSupabase = await createSupabaseServerClient();
  const { data: { user } } = await sessionSupabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/app/${slug}`)}`);
  const isPlatformAdmin = await isServonasPlatformAdmin(user);
  const supabase = isPlatformAdmin ? getSupabaseAdmin() : sessionSupabase;
  if (!supabase) throw new Error("Platform administration is unavailable.");
  const { data: business, error } = await supabase.from("businesses").select("id,name,slug,owner_user_id,business_model,email,phone,logo_url,primary_color,enabled_modules,created_at,updated_at,onboarding_completed_at,timezone,website_url,address_line1,address_line2,city,state,postal_code,created_by,updated_by,is_deleted,display_name,country,operating_model,industry_profile,industry_other").eq("slug", slug).eq("is_deleted",false).maybeSingle();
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
    const entitlementSummary = await getEntitlementSummary(sessionSupabase, business.id);
    return { supabase, user, business, role: "owner", isPlatformAdmin: false, entitlementSummary };
  }
  const { data: membership, error: membershipError } = await supabase.from("business_members").select("role").eq("business_id", business.id).eq("user_id", user.id).maybeSingle();
  if (membershipError) throw new Error(`Unable to verify workspace access: ${membershipError.message}`);
  if (!membership) notFound();
  const entitlementSummary = await getEntitlementSummary(sessionSupabase, business.id);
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
  const entitlement = context.entitlementSummary.entitlement;
  if (evaluateCapability(entitlement, "website_builder").allowed ||
      evaluateCapability(entitlement, "business_onboarding").allowed) return context;
  return requireWorkspaceCapability(slug, "website_builder");
}

/** Resolve financial authority for this workspace on every server request.
 * The synthetic role is only returned after the database authorizes the user.
 */
export async function requireFinancialWorkspace(slug: string) {
  const context = await requireWorkspace(slug);
  const {data,error} = await context.supabase.rpc("financial_authorization", {p_business_id: context.business.id});
  if (!context.isPlatformAdmin && (error || !data?.ordinary)) {
    redirect(`/app/${encodeURIComponent(slug)}?error=${encodeURIComponent("Financial access is restricted.")}`);
  }
  return {...context, role: context.role === "manager" ? "financial_manager" : context.role};
}
export async function requireFinancialAdministration(slug: string) {
  const context = await requireWorkspace(slug);
  const {data,error} = await context.supabase.rpc("financial_authorization", {p_business_id: context.business.id});
  if (error || !data?.permission_admin) {
    redirect(`/app/${encodeURIComponent(slug)}?error=${encodeURIComponent("Financial administration is restricted.")}`);
  }
  return context;
}

export async function resolveWorkspaceFinancialAccess(context:Awaited<ReturnType<typeof requireWorkspace>>) {
  if(context.isPlatformAdmin)return true;
  const {data,error}=await context.supabase.rpc("financial_authorization",{p_business_id:context.business.id});
  return !error && data?.ordinary===true;
}

export async function requireFinancialWorkspaceCapability(slug:string,capability:CapabilityCode) {
  await requireWorkspaceCapability(slug,capability);
  return requireFinancialWorkspace(slug);
}
export async function requireFinancialAdministrationCapability(slug:string,capability:CapabilityCode) {
  await requireWorkspaceCapability(slug,capability);
  return requireFinancialAdministration(slug);
}
