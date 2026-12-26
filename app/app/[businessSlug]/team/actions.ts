"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { classifyInvitationDelivery, invitationDeliveryMessage, type InvitationDeliveryOutcome } from "@/lib/invitationDelivery";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {issueAuthRegistrationPermit} from "@/lib/authRegistrationPermit";
import { requireWorkspaceCapability } from "@/lib/workspace";

const value = (formData: FormData, key: string) => String(formData.get(key) ?? "").trim();
const escapeHtml = (input: string) => input.replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;",
}[character]!));

function supabaseInvitationErrorDetails(error: unknown) {
  const authError = error as Error & {
    code?: string;
    status?: number;
    response?: unknown;
    cause?: unknown;
    toJSON?: () => unknown;
  };
  let jsonString: string;
  try {
    jsonString = JSON.stringify(error);
  } catch (serializationError) {
    jsonString = `[JSON.stringify failed: ${serializationError instanceof Error ? serializationError.message : String(serializationError)}]`;
  }

  return {
    message: authError?.message ?? String(error),
    status: authError?.status,
    code: authError?.code,
    name: authError?.name,
    stack: authError?.stack,
    jsonString,
    rawError: error,
  };
}

type InvitationDeliveryResult = {
  outcome: InvitationDeliveryOutcome;
  errorMessage?: string;
};

async function existingUserId(email: string) {
  const admin = getSupabaseAdmin();
  if (!admin) return null;
  const { data, error } = await admin.from("profiles").select("id").ilike("email", email).maybeSingle();
  if (error) console.error("Invitation existing-user lookup failed", { code: error.code });
  return data?.id ?? null;
}

async function deliverExistingUserInvitation({
  email, businessName, invitationLink, redirectTo, businessId, invitationId,
}: {
  email: string; businessName: string; invitationLink: string; redirectTo: string;
  businessId: string; invitationId: string;
}): Promise<InvitationDeliveryResult> {
  const admin = getSupabaseAdmin();
  if (!admin) {
    console.warn("Existing-user invitation email not attempted", {
      reason: "supabase_admin_not_configured", businessId, invitationId,
    });
    return { outcome: "not_configured" };
  }

  const { error: otpError } = await admin.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: redirectTo,
      shouldCreateUser: false,
      data: { business_name: businessName },
    },
  });
  if (!otpError) {
    console.info("Existing-user invitation sign-in email accepted", {
      provider: "supabase_auth", businessId, invitationId, redirectTo,
    });
    return { outcome: "sent" };
  }
  const otpDetails = supabaseInvitationErrorDetails(otpError);
  console.error("Existing-user Supabase invitation email failed", {
    provider: "supabase_auth", businessId, invitationId,
    message: otpDetails.message, status: otpDetails.status, code: otpDetails.code,
    name: otpDetails.name, jsonString: otpDetails.jsonString, redirectTo,
  });

  if (process.env.EMAIL_DELIVERY_MODE !== "live" || !process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
    return { outcome: "failed" };
  }
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM,
        to: [email],
        subject: `You’re invited to join ${businessName}`,
        text: `You already have a Servonas account. Sign in with this email, then accept the invitation:\n\n${invitationLink}`,
        html: `<div style="font-family:Arial,sans-serif;line-height:1.6"><h2>Join ${escapeHtml(businessName)}</h2><p>You already have a Servonas account. Sign in with this email, then accept the invitation.</p><p><a href="${escapeHtml(invitationLink)}">Accept invitation</a></p></div>`,
      }),
    });
    const result = await response.json() as { id?: string; message?: string; name?: string; statusCode?: number };
    if (!response.ok || !result.id) {
      console.error("Existing-user invitation email failed", {
        provider: "resend", businessId, invitationId, httpStatus: response.status,
        providerStatus: result.statusCode, providerError: result.name, reason: result.message,
      });
      return { outcome: "failed" };
    }
    console.info("Existing-user invitation email sent", {
      provider: "resend", businessId, invitationId, providerMessageId: result.id,
    });
    return { outcome: "sent" };
  } catch (error) {
    console.error("Existing-user invitation email request failed", {
      businessId, invitationId, errorName: error instanceof Error ? error.name : "unknown",
      errorMessage: error instanceof Error ? error.message : String(error),
    });
    return { outcome: "failed" };
  }
}

async function siteOrigin() {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const requestOrigin = (await headers()).get("origin");
  const candidate = (configured || requestOrigin || "http://localhost:3000").replace(/\/$/, "");
  try {
    const url = new URL(candidate);
    return url.protocol === "http:" || url.protocol === "https:" ? url.origin : "http://localhost:3000";
  } catch {
    console.error("Invitation site URL is invalid", { configured: Boolean(configured), hasRequestOrigin: Boolean(requestOrigin) });
    return "http://localhost:3000";
  }
}

async function deliverInvitation({
  email, businessName, redirectTo, invitationLink, businessId, invitationId, userAlreadyExists,
}: {
  email: string; businessName: string; redirectTo: string; invitationLink: string;
  businessId: string; invitationId: string; userAlreadyExists: boolean;
}): Promise<InvitationDeliveryResult> {
  if (userAlreadyExists) {
    return deliverExistingUserInvitation({ email, businessName, invitationLink, redirectTo, businessId, invitationId });
  }
  const admin = getSupabaseAdmin();
  if (!admin) {
    console.warn("Invitation email not attempted", { reason: "supabase_admin_not_configured", businessId, invitationId });
    return { outcome: classifyInvitationDelivery({ adminConfigured: false, hasAuthUser: false, hasError: false }) };
  }
  try {
    const inviteProof=await issueAuthRegistrationPermit(admin,email);
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo,
      data: { business_name: businessName, phase3g8_invite_proof:inviteProof },
    });
    const user = data?.user;
    const outcome = classifyInvitationDelivery({
      adminConfigured: true,
      hasAuthUser: Boolean(user?.id),
      hasError: Boolean(error),
    });
    if (error) {
      const details = supabaseInvitationErrorDetails(error);
      const existingAccountError = details.code === "email_exists"
        || /already (been )?registered|already exists|email.*in use/i.test(details.message);
      console.error("Supabase Auth invitation failed — complete error diagnostics", {
        provider: "supabase_auth",
        businessId,
        invitationId,
        message: details.message,
        status: details.status,
        code: details.code,
        name: details.name,
        stack: details.stack,
        jsonString: details.jsonString,
        rawError: details.rawError,
        authUserCreated: Boolean(user?.id),
        redirectTo,
      }, error);
      if (existingAccountError) {
        console.info("Supabase Auth account already exists; using business invitation link delivery", {
          businessId, invitationId,
        });
        return deliverExistingUserInvitation({
          email, businessName, invitationLink, redirectTo, businessId, invitationId,
        });
      }
      return { outcome, errorMessage: details.message };
    } else {
      console.info("Supabase Auth invitation result", {
        provider: "supabase_auth",
        businessId,
        invitationId,
        authUserId: user?.id,
        invitedAt: user?.invited_at,
        confirmationSentAt: user?.confirmation_sent_at,
        messageId: null,
        redirectTo,
      });
    }
    return { outcome };
  } catch (error) {
    const details = supabaseInvitationErrorDetails(error);
    console.error("Supabase Auth invitation request threw — complete error diagnostics", {
      provider: "supabase_auth",
      businessId,
      invitationId,
      message: details.message,
      status: details.status,
      code: details.code,
      name: details.name,
      stack: details.stack,
      jsonString: details.jsonString,
      rawError: details.rawError,
      redirectTo,
    }, error);
    return { outcome: "failed", errorMessage: details.message };
  }
}

async function teamContext(businessSlug: string, capability: "team_management" | "employee_invitations") {
  const { supabase, user, business, role } = await requireWorkspaceCapability(businessSlug, capability);
  if (!["owner", "admin", "platform_admin"].includes(role)) {
    redirect(`/app/${businessSlug}/team?error=${encodeURIComponent("Only owners and admins can manage team access.")}`);
  }
  return { supabase, user, business };
}

export async function updateTeamMemberRole(businessSlug: string, formData: FormData) {
  const { supabase, business } = await teamContext(businessSlug, "team_management");
  const memberUserId = value(formData, "memberUserId");
  const role = value(formData, "role");
  if (!memberUserId || !["admin", "manager", "staff"].includes(role)) {
    redirect(`/app/${businessSlug}/team?error=${encodeURIComponent("Choose a valid team member role.")}`);
  }
  const { data: member } = await supabase.from("business_members").select("role")
    .eq("business_id", business.id).eq("user_id", memberUserId).maybeSingle();
  if (!member || member.role === "owner") {
    redirect(`/app/${businessSlug}/team?error=${encodeURIComponent("The business owner role cannot be changed here.")}`);
  }
  const { error } = await supabase.from("business_members").update({ role })
    .eq("business_id", business.id).eq("user_id", memberUserId);
  if (error) {
    console.error("Team member role update failed", { code: error.code, businessId: business.id, memberUserId });
    redirect(`/app/${businessSlug}/team?error=${encodeURIComponent("The team member role could not be updated.")}`);
  }
  revalidatePath(`/app/${businessSlug}`);
  revalidatePath(`/app/${businessSlug}/team`);
  redirect(`/app/${businessSlug}/team?success=${encodeURIComponent("Workspace role updated.")}`);
}

export async function inviteTeamMember(businessSlug: string, formData: FormData) {
  const result=await createAndDeliverEmployeeInvitation(businessSlug,value(formData,"email"),value(formData,"role"),value(formData,"employeeId")||undefined,formData.get("technicianAccess")==="on");
  if(result.error)redirect(`/app/${businessSlug}/team?error=${encodeURIComponent(result.error)}`);
  revalidatePath(`/app/${businessSlug}/team`);
  redirect(`/app/${businessSlug}/team?success=${encodeURIComponent(invitationDeliveryMessage(result.outcome!))}&inviteLink=${encodeURIComponent(result.invitationLink!)}`);
}

export async function createAndDeliverEmployeeInvitation(businessSlug:string,emailInput:string,roleInput:string,employeeId?:string,technicianAccess=false) {
  const { supabase, user, business } = await teamContext(businessSlug, "employee_invitations");
  const email=emailInput.trim().toLowerCase(),role=roleInput.trim();
  if (!email.includes("@") || !["admin", "manager", "staff"].includes(role)) {
    return {error:"Enter a valid email and role."};
  }
  const {data:employee,error:employeeError}=await supabase.from("employees").select("id,first_name,last_name,email,employee_type").eq("business_id",business.id).eq(employeeId?"id":"email",employeeId??email).maybeSingle();
  if(employeeError||!employee||!employee.first_name?.trim()||!employee.last_name?.trim()||employee.email?.toLowerCase()!==email) return {error:"Select or create an employee with a first name, last name, and matching email before inviting."};
  if (technicianAccess && employee.employee_type !== "technician") return {error:"Technician access requires an employee configured with the technician role."};
  const userId = await existingUserId(email);
  if (userId) {
    const admin = getSupabaseAdmin();
    const { data: existingMembership, error: membershipError } = await admin!.from("business_members")
      .select("user_id").eq("business_id", business.id).eq("user_id", userId).maybeSingle();
    if (membershipError) {
      console.error("Invitation membership lookup failed", { code: membershipError.code, businessId: business.id });
      return {error:"Existing membership could not be checked."};
    }
    if (existingMembership) {
      return {error:"That user is already a member of this business."};
    }
  }
  const { data: invitation, error } = await supabase.from("business_invitations").upsert({
    business_id: business.id, email, role, invited_by: user.id,
    accepted_at: null, accepted_by: null, employee_id: employee.id, technician_access_requested: technicianAccess,
    expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
  }, { onConflict: "business_id,email" }).select("id,token").single();
  if (error || !invitation) {
    console.error("Business invitation save failed", { code: error?.code, businessId: business.id });
    return {error:"The invitation could not be saved."};
  }
  const origin = await siteOrigin();
  const next = `/invite/accept?token=${invitation.token}`;
  const invitationLink = `${origin}${next}`;
  const redirectTo = `${origin}/auth/invite-callback?next=${encodeURIComponent(next)}`;
  const delivery = await deliverInvitation({
    email, businessName: business.name, redirectTo, invitationLink,
    businessId: business.id, invitationId: invitation.id, userAlreadyExists: Boolean(userId),
  });
  return {outcome:delivery.outcome,invitationLink};
}

export async function resendInvitation(businessSlug: string, formData: FormData) {
  const { supabase, business } = await teamContext(businessSlug, "employee_invitations");
  const invitationId = value(formData, "invitationId");
  const { data: invitation } = await supabase.from("business_invitations").select("id,email,token,accepted_at").eq("id", invitationId).eq("business_id", business.id).maybeSingle();
  if (!invitation || invitation.accepted_at) {
    redirect(`/app/${businessSlug}/team?error=${encodeURIComponent("Pending invitation not found.")}`);
  }
  const expiresAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
  const { error } = await supabase.from("business_invitations").update({ expires_at: expiresAt }).eq("id", invitation.id).eq("business_id", business.id);
  if (error) redirect(`/app/${businessSlug}/team?error=${encodeURIComponent("The invitation could not be renewed.")}`);
  const origin = await siteOrigin();
  const next = `/invite/accept?token=${invitation.token}`;
  const invitationLink = `${origin}${next}`;
  const userId = await existingUserId(invitation.email);
  const delivery = await deliverInvitation({
    email: invitation.email, businessName: business.name,
    redirectTo: `${origin}/auth/invite-callback?next=${encodeURIComponent(next)}`,
    invitationLink, businessId: business.id, invitationId: invitation.id,
    userAlreadyExists: Boolean(userId),
  });
  revalidatePath(`/app/${businessSlug}`);
  revalidatePath(`/app/${businessSlug}/team`);
  redirect(`/app/${businessSlug}/team?success=${encodeURIComponent(invitationDeliveryMessage(delivery.outcome))}&inviteLink=${encodeURIComponent(invitationLink)}`);
}

export async function revokeInvitation(businessSlug: string, formData: FormData) {
  const { supabase, business } = await teamContext(businessSlug, "employee_invitations");
  const invitationId = value(formData, "invitationId");
  const { error } = await supabase.from("business_invitations").delete().eq("id", invitationId).eq("business_id", business.id);
  if (error) {
    console.error("Business invitation revoke failed", { code: error.code, businessId: business.id, invitationId });
    redirect(`/app/${businessSlug}/team?error=${encodeURIComponent("The invitation could not be revoked.")}`);
  }
  revalidatePath(`/app/${businessSlug}`);
  revalidatePath(`/app/${businessSlug}/team`);
  redirect(`/app/${businessSlug}/team?success=${encodeURIComponent("Invitation revoked.")}`);
}

export async function enableTechnician(businessSlug: string, formData: FormData) {
  const { supabase, user, business } = await teamContext(businessSlug, "team_management");
  const memberUserId = value(formData, "memberUserId");
  const { data: member } = await supabase.from("business_members")
    .select("user_id")
    .eq("business_id", business.id).eq("user_id", memberUserId).maybeSingle();
  if (!member) redirect(`/app/${businessSlug}/team?error=${encodeURIComponent("Team member not found.")}`);
  const { data: employee, error: employeeError } = await supabase.from("employees")
    .select("id,preferred_name")
    .eq("business_id", business.id).eq("auth_user_id", memberUserId).maybeSingle();
  if (employeeError || !employee) {
    console.error("Technician employee identity lookup failed", {
      code: employeeError?.code, businessId: business.id, memberUserId,
    });
    redirect(`/app/${businessSlug}/team?error=${encodeURIComponent("Create an employee record with a preferred name before enabling technician access.")}`);
  }
  const { data: existing } = await supabase.from("technician_profiles").select("id")
    .eq("business_id", business.id).eq("member_user_id", memberUserId).maybeSingle();
  const result = existing
    ? await supabase.from("technician_profiles").update({
        employee_id: employee.id, display_name: employee.preferred_name, is_active: true, is_technician: true,
        can_be_assigned_jobs: true, technician_status: "available", updated_by: user.id,
      }).eq("id", existing.id).eq("business_id", business.id)
    : await supabase.from("technician_profiles").insert({
        business_id: business.id, member_user_id: memberUserId, employee_id: employee.id,
        display_name: employee.preferred_name,
        is_active: true, is_technician: true, can_be_assigned_jobs: true,
        technician_status: "available", created_by: user.id, updated_by: user.id,
      });
  if (result.error) {
    console.error("Technician capability enable failed", {
      code: result.error.code, businessId: business.id, memberUserId,
    });
    redirect(`/app/${businessSlug}/team?error=${encodeURIComponent("Technician access could not be enabled.")}`);
  }
  revalidatePath(`/app/${businessSlug}`);
  revalidatePath(`/app/${businessSlug}/dispatch`);
  revalidatePath(`/app/${businessSlug}/team`);
  redirect(`/app/${businessSlug}/team?success=${encodeURIComponent("Technician access enabled.")}`);
}

export async function disableTechnician(businessSlug: string, formData: FormData) {
  const { supabase, user, business } = await teamContext(businessSlug, "team_management");
  const memberUserId = value(formData, "memberUserId");
  const { data: technician } = await supabase.from("technician_profiles").select("id")
    .eq("business_id", business.id).eq("member_user_id", memberUserId).maybeSingle();
  if (!technician) redirect(`/app/${businessSlug}/team?error=${encodeURIComponent("Technician profile not found.")}`);
  const { count } = await supabase.from("jobs").select("id", { count: "exact", head: true })
    .eq("business_id", business.id).eq("assigned_technician_id", technician.id)
    .eq("is_deleted", false).not("status", "in", '("completed","canceled","declined")');
  if ((count ?? 0) > 0) {
    redirect(`/app/${businessSlug}/team?error=${encodeURIComponent("Reassign this technician’s active jobs before disabling technician access.")}`);
  }
  const { error } = await supabase.from("technician_profiles").update({
    is_active: false, can_be_assigned_jobs: false, technician_status: "off_duty", updated_by: user.id,
  }).eq("id", technician.id).eq("business_id", business.id);
  if (error) {
    console.error("Technician capability disable failed", {
      code: error.code, businessId: business.id, memberUserId,
    });
    redirect(`/app/${businessSlug}/team?error=${encodeURIComponent("Technician access could not be disabled.")}`);
  }
  revalidatePath(`/app/${businessSlug}`);
  revalidatePath(`/app/${businessSlug}/dispatch`);
  revalidatePath(`/app/${businessSlug}/team`);
  redirect(`/app/${businessSlug}/team?success=${encodeURIComponent("Technician access disabled.")}`);
}

export async function setEmployeeCollectionPermission(businessSlug: string, formData: FormData) {
  const { supabase, business } = await teamContext(businessSlug, "team_management");
  const employeeId = value(formData, "employeeId");
  const enabled = formData.has("collectionPermission") ? formData.has("collectionPermission") : value(formData, "enabled") === "true";
  if (!employeeId) redirect(`/app/${businessSlug}/team?error=${encodeURIComponent("Employee not found.")}`);
  const { error } = await supabase.rpc("set_employee_collection_permission", {
    p_business_id: business.id, p_employee_id: employeeId, p_enabled: enabled,
  });
  if (error) {
    console.error("Employee collection permission update failed", { code: error.code, businessId: business.id, employeeId });
    redirect(`/app/${businessSlug}/team/${employeeId}?error=${encodeURIComponent("Collection permission could not be changed.")}`);
  }
  revalidatePath(`/app/${businessSlug}/team/${employeeId}`);
  revalidatePath(`/app/${businessSlug}/team`);
  redirect(`/app/${businessSlug}/team/${employeeId}?success=${encodeURIComponent(enabled ? "Cash/check collection permission enabled." : "Cash/check collection permission disabled.")}`);
}

export async function setEmployeeFinancialPermission(businessSlug:string, employeeId:string, formData:FormData) {
  const {supabase,business}=await (await import("@/lib/workspace")).requireFinancialAdministration(businessSlug);
  const enabled=formData.get("enabled")==="true";
  const {error}=await supabase.rpc("set_employee_financial_permission",{
    p_business_id:business.id,p_employee_id:employeeId,p_enabled:enabled,
  });
  if(error)redirect(`/app/${encodeURIComponent(businessSlug)}/team/${encodeURIComponent(employeeId)}?error=${encodeURIComponent("Financial permission could not be changed.")}`);
  revalidatePath(`/app/${businessSlug}/team/${employeeId}`);
  revalidatePath(`/app/${businessSlug}`,"layout");
  redirect(`/app/${encodeURIComponent(businessSlug)}/team/${encodeURIComponent(employeeId)}?success=${encodeURIComponent("Financial permission updated.")}`);
}
