"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {issueAuthRegistrationPermit} from "@/lib/authRegistrationPermit";
import { invitationDeliveryMessage } from "@/lib/invitationDelivery";
import { activationPasswordError, invitationFailureMessage } from "@/lib/ownerActivation";
import { validWorkspaceSlug } from "@/lib/access";
import { INDUSTRY_PROFILES, type IndustryProfile } from "@/lib/onboardingProfile";
import {
  normalizeCustomerType,
  requirePlatformAdminSession,
  siteOrigin,
} from "@/lib/adminBusinessSetup";

const text = (formData: FormData, key: string) => String(formData.get(key) ?? "").trim();
const uuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value);

function normalizeSlug(input: string) {
  return input.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").replace(/-{2,}/g, "-");
}

function normalizeIndustry(input: string) {
  const normalized = input.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return INDUSTRY_PROFILES.includes(normalized as IndustryProfile) ? normalized : "";
}

function target(path: string, kind: "error" | "success", message: string) {
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}${kind}=${encodeURIComponent(message)}`;
}

export async function createAdminBusiness(formData: FormData) {
  const { supabase, user } = await requirePlatformAdminSession();
  const businessName = text(formData, "businessName");
  const ownerEmail = text(formData, "ownerEmail").toLowerCase();
  const ownerFirstName = text(formData, "ownerFirstName");
  const ownerLastName = text(formData, "ownerLastName");
  const customerType = normalizeCustomerType(text(formData, "customerType"));
  const industry = normalizeIndustry(text(formData, "industry"));
  const slug = normalizeSlug(text(formData, "slug") || businessName);
  if (businessName.length < 2 || !ownerEmail || !validWorkspaceSlug(slug)) {
    redirect(target("/app/admin/businesses/new", "error", "Business name, owner email, and a valid workspace URL are required."));
  }
  const payload = {
    p_name: businessName,
    p_slug: slug,
    p_owner_email: ownerEmail,
    p_owner_first_name: ownerFirstName || null,
    p_owner_last_name: ownerLastName || null,
    p_owner_phone: text(formData, "ownerPhone") || null,
    p_business_email: text(formData, "businessEmail") || null,
    p_business_phone: text(formData, "businessPhone") || null,
    p_website_url: text(formData, "websiteUrl") || null,
    p_city: text(formData, "city") || null,
    p_state: text(formData, "state") || null,
    p_postal_code: text(formData, "postalCode") || null,
    p_service_area: text(formData, "serviceArea") || null,
    p_timezone: text(formData, "timezone") || "America/Phoenix",
    p_industry: industry || null,
    p_customer_type: customerType,
    p_internal_admin_notes: text(formData, "internalAdminNotes") || null,
    p_created_by: user.id,
  };
  const { data, error } = await supabase.rpc("admin_create_business_setup", payload);
  if (error) {
    console.error("Admin business creation failed", { code: error.code, message: error.message });
    const message = error.code === "23505"
      ? "That business name, workspace URL, or owner email is already in use."
      : "The business could not be created.";
    redirect(target("/app/admin/businesses/new", "error", message));
  }
  const created = Array.isArray(data) ? data[0] : data;
  if (!created?.slug) {
    redirect(target("/app/admin/businesses/new", "error", "The business was created, but the workspace could not be opened."));
  }
  revalidatePath("/app/admin/businesses");
  redirect(`/app/admin/businesses/${created.id}?success=${encodeURIComponent("Business created. You can finish setup before inviting the owner.")}`);
}

export async function updateAdminBusinessDetails(formData: FormData) {
  const { supabase, user } = await requirePlatformAdminSession();
  const businessId = text(formData, "businessId");
  const industry = normalizeIndustry(text(formData, "industry"));
  if (!uuid(businessId)) redirect(target("/app/admin/businesses", "error", "Invalid business."));
  const { error } = await supabase.rpc("admin_update_business_setup", {
    p_business_id: businessId,
    p_name: text(formData, "businessName") || null,
    p_industry: industry || null,
    p_business_phone: text(formData, "businessPhone") || null,
    p_business_email: text(formData, "businessEmail") || null,
    p_website_url: text(formData, "websiteUrl") || null,
    p_city: text(formData, "city") || null,
    p_state: text(formData, "state") || null,
    p_postal_code: text(formData, "postalCode") || null,
    p_service_area: text(formData, "serviceArea") || null,
    p_timezone: text(formData, "timezone") || null,
    p_owner_first_name: text(formData, "ownerFirstName") || null,
    p_owner_last_name: text(formData, "ownerLastName") || null,
    p_owner_email: text(formData, "ownerEmail").toLowerCase() || null,
    p_owner_phone: text(formData, "ownerPhone") || null,
    p_customer_type: normalizeCustomerType(text(formData, "customerType")),
    p_internal_admin_notes: text(formData, "internalAdminNotes") || null,
    p_updated_by: user.id,
  });
  if (error) {
    console.error("Admin business update failed", { businessId, code: error.code, message: error.message });
    redirect(target(`/app/admin/businesses/${businessId}`, "error", "Business details could not be saved."));
  }
  revalidatePath(`/app/admin/businesses/${businessId}`);
  revalidatePath("/app/admin/businesses");
  redirect(target(`/app/admin/businesses/${businessId}`, "success", "Business details saved."));
}

export async function sendOwnerInvitation(formData: FormData) {
  const { supabase, admin, user } = await requirePlatformAdminSession();
  const businessId = text(formData, "businessId");
  if (!uuid(businessId)) redirect(target("/app/admin/businesses", "error", "Invalid business."));
  const { data: setup } = await admin
    .from("platform_business_owner_setups")
    .select("owner_email,owner_first_name,owner_status,businesses!inner(name,slug)")
    .eq("business_id", businessId)
    .maybeSingle();
  if (!setup?.owner_email) {
    redirect(target(`/app/admin/businesses/${businessId}`, "error", "Add the owner email before sending an invitation."));
  }
  if (setup.owner_status === "activated") {
    redirect(target(`/app/admin/businesses/${businessId}`, "success", "Owner access is already activated."));
  }
  const business = Array.isArray(setup.businesses) ? setup.businesses[0] : setup.businesses;
  const redirectTo = `${await siteOrigin()}/auth/callback?next=${encodeURIComponent(`/activate?business=${business.slug}`)}`;
  const invitationLink = `${await siteOrigin()}/activate?business=${encodeURIComponent(business.slug)}`;
  if (setup.owner_status === "invited") {
    const { error } = await supabase.auth.resend({
      type: "signup", email: setup.owner_email, options: { emailRedirectTo: redirectTo },
    });
    if (error) {
      console.warn("Owner confirmation resend failed", { businessId, code: error.code ?? "unknown" });
      redirect(target(`/app/admin/businesses/${businessId}`, "error", "Confirmation could not be resent. The invitation status was preserved."));
    }
    redirect(target(`/app/admin/businesses/${businessId}`, "success", "Confirmation resend requested. Verified owners can sign in and activate their workspace."));
  }
  let inviteProof:string;
  try{inviteProof=await issueAuthRegistrationPermit(admin,setup.owner_email);}
  catch{redirect(target(`/app/admin/businesses/${businessId}`, "error", "The invitation could not be prepared. Please try again."));}
  const { data: authInvite, error: authError } = await admin.auth.admin.inviteUserByEmail(setup.owner_email, {
    redirectTo,
    data: { business_slug: business.slug, business_name: business.name, owner_activation: true, phase3g8_invite_proof:inviteProof },
  });
  if (authError || !authInvite?.user?.id) {
    console.warn("Owner invitation delivery failed", { businessId, code: authError?.code ?? "unknown" });
    if (authError?.code === "email_exists") {
      // Supabase deliberately does not reveal whether a signup is confirmed.
      // Request confirmation for a pending signup; existing users can sign in.
      const { error: resendError } = await supabase.auth.resend({
        type: "signup", email: setup.owner_email, options: { emailRedirectTo: redirectTo },
      });
      if (resendError) console.warn("Owner confirmation resend failed", { businessId, code: resendError.code ?? "unknown" });
    }
    redirect(target(`/app/admin/businesses/${businessId}`, "error", invitationFailureMessage(authError?.code)));
  }
  const { error: updateError } = await supabase.rpc("admin_mark_owner_invitation_status", {
    p_business_id: businessId, p_owner_status: "invited",
    p_owner_invited_at: new Date().toISOString(), p_owner_activation_link: invitationLink, p_changed_by: user.id,
  });
  if (updateError) {
    console.error("Owner invitation status update failed", { businessId, code: updateError.code });
    redirect(target(`/app/admin/businesses/${businessId}`, "error", "The invitation was sent, but its status could not be saved. Check the owner account before retrying."));
  }
  revalidatePath(`/app/admin/businesses/${businessId}`);
  redirect(target(`/app/admin/businesses/${businessId}`, "success", invitationDeliveryMessage("sent")));
}

async function verifiedActivationContext(businessSlug: string) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  const path = `/activate?business=${encodeURIComponent(businessSlug)}`;
  if (!user) redirect(`/login?next=${encodeURIComponent(path)}`);
  if (!user.email_confirmed_at || !user.email) redirect(target(path, "error", "Verify your email before activating this workspace."));
  const admin = getSupabaseAdmin();
  if (!admin) redirect(target(path, "error", "Activation is temporarily unavailable."));
  const { data: business } = await admin.from("businesses").select("id,slug").eq("slug", businessSlug).eq("is_deleted", false).maybeSingle();
  if (!business) redirect("/app");
  const { data: setup } = await admin.from("platform_business_owner_setups").select("owner_email").eq("business_id", business.id).maybeSingle();
  if (!setup || setup.owner_email.toLowerCase() !== user.email.toLowerCase()) {
    redirect(target(path, "error", "Sign in with the verified email invited to this workspace."));
  }
  return { supabase, admin, user, business, path };
}

async function finishOwnerActivation(context: Awaited<ReturnType<typeof verifiedActivationContext>>) {
  const { admin, user, business, path } = context;
  const { error } = await admin.rpc("activate_admin_created_business_owner", {
    p_business_id: business.id, p_user_id: user.id, p_user_email: user.email!.toLowerCase(),
  });
  if (error) {
    console.error("Owner activation failed", { businessId: business.id, code: error.code });
    redirect(target(path, "error", "This workspace could not be activated for this account. Contact your administrator."));
  }
  revalidatePath("/app");
  redirect(`/app/${business.slug}?activated=1`);
}

export async function activateAdminCreatedOwner(formData: FormData) {
  const slug = text(formData, "businessSlug");
  const path = `/activate?business=${encodeURIComponent(slug)}`;
  const password = String(formData.get("password") ?? "");
  if (password.length < 8) redirect(target(path, "error", "Password must contain at least 8 characters."));
  if (password !== String(formData.get("confirmPassword") ?? "")) redirect(target(path, "error", "Passwords do not match."));
  const context = await verifiedActivationContext(slug);
  const { error } = await context.supabase.auth.updateUser({ password });
  if (error) {
    console.warn("Owner password activation failed", { code: error.code ?? "unknown", status: error.status });
    redirect(target(path, "error", activationPasswordError(error.code)));
  }
  return finishOwnerActivation(context);
}

export async function activateExistingAdminOwner(formData: FormData) {
  return finishOwnerActivation(await verifiedActivationContext(text(formData, "businessSlug")));
}

export async function ensureInternalTestAccess(formData: FormData) {
  const { supabase } = await requirePlatformAdminSession();
  const businessId = text(formData, "businessId");
  if (!uuid(businessId)) redirect(target("/app/admin/businesses", "error", "Invalid business."));
  const reason=text(formData,"reason"), confirmation=text(formData,"confirmation");
  if(reason.length<5||confirmation!=="CONFIRM")redirect(target(`/app/admin/businesses/${businessId}`,"error","Reason and confirmation required."));
  const { error } = await supabase.rpc("platform_repair_internal_access", {
    b: businessId, reason, confirmation,
  });
  if (error) redirect(target(`/app/admin/businesses/${businessId}`, "error", "Internal/Test access could not be enabled."));
  revalidatePath(`/app/admin/businesses/${businessId}`);
  redirect(target(`/app/admin/businesses/${businessId}`, "success", "Internal/Test access verified without billing."));
}
