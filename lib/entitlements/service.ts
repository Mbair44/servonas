import {getSupabaseAdmin} from "../supabaseAdmin.ts";
import type { SupabaseClient } from "@supabase/supabase-js";
import { capabilityCodes, type CapabilityCode } from "./catalog.ts";
import { entitlementCatalog, isEntitlementCode } from "./catalog.ts";
import { effectiveStatus, evaluateCapability, type EntitlementRecord } from "./evaluate.ts";
import { EntitlementAccessError, EntitlementEvaluationError } from "./errors.ts";

export type CurrentEntitlement = EntitlementRecord & {
  business_id: string;
  source: string;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type EntitlementSummary = {
  entitlement: CurrentEntitlement | null;
  effectiveStatus: ReturnType<typeof effectiveStatus> | null;
  name: string | null;
  capabilities: readonly CapabilityCode[];
  limits: Readonly<Record<string, number | boolean | null>>;
  suspended?: boolean;
  complimentary?: boolean;
  complimentaryEndsAt?: string | null;
  lifecycleFallback?: boolean;
};

const currentStates = new Set(["scheduled", "active", "grace_period"]);

export async function getCurrentEntitlement(
  supabase: SupabaseClient,
  businessId: string,
): Promise<CurrentEntitlement | null> {
  const { data, error } = await supabase
    .from("business_entitlements")
    .select("id,business_id,entitlement_key,status,source,starts_at,ends_at,grace_period_ends_at,version,metadata,created_at,updated_at")
    .eq("business_id", businessId)
    .order("starts_at", { ascending: false })
    .order("created_at", { ascending: false })
    ;

  if (error) {
    console.error("Entitlement evaluation query failed", {
      businessId,
      code: error.code,
    });
    throw new EntitlementEvaluationError(error.code);
  }

  const rows = (data ?? []) as CurrentEntitlement[];
  // An administrative suspension takes precedence over a later billing grant.
  return rows.find((row) => row.status === "suspended") ??
    rows.find((row) => row.status === "active" || row.status === "grace_period") ??
    rows.find((row) => currentStates.has(row.status)) ?? rows[0] ?? null;
}

export const overridableCapabilities = ["timekeeping","advanced_team_permissions","advanced_reporting","advanced_marketing_analytics"] as const;

type AccessSnapshot = { plan: string | null; suspended: boolean; complimentary: boolean; grant_ends_at: string | null; overrides: Record<string, boolean> };

export async function getEffectiveEntitlement(supabase: SupabaseClient, businessId: string) {
  const {data, error} = await supabase.rpc("platform_access_snapshot", {p_business_id: businessId});
  if (error || !data || typeof data !== "object") throw new EntitlementEvaluationError(error?.code);
  const snapshot = data as AccessSnapshot;
  const underlying = await getCurrentEntitlement(supabase, businessId);
  const now = new Date().toISOString();
  const synthetic = (key:string, status:string, ends:string|null):CurrentEntitlement => ({
    id:businessId,business_id:businessId,entitlement_key:key,status,source:"platform_control",
    starts_at:"1970-01-01T00:00:00Z",ends_at:ends,metadata:{},created_at:now,updated_at:now,
  });
  const lifecycleFallback = snapshot.plan==="starter" && !!underlying &&
    ((underlying.entitlement_key==="pilot" && underlying.source==="pilot") ||
     (underlying.entitlement_key!=="starter" && underlying.source==="billing_sync"));
  const entitlement = snapshot.suspended ? synthetic(underlying?.entitlement_key ?? "starter","suspended",null)
    : lifecycleFallback && !snapshot.complimentary ? {...synthetic("starter","active",null),
      source:"system",starts_at:underlying!.starts_at,metadata:{provisioned_by:"lifecycle_fallback"}}
    : snapshot.complimentary && snapshot.plan ? synthetic(snapshot.plan,"active",snapshot.grant_ends_at)
    : snapshot.plan ? underlying : null;
  return {entitlement, snapshot, lifecycleFallback: lifecycleFallback && !snapshot.complimentary};
}

export function applyCapabilityOverrides(base: readonly CapabilityCode[], overrides: Record<string,boolean>) {
  const result = new Set(base);
  for (const key of overridableCapabilities) {
    if (overrides[key] === true) result.add(key);
    if (overrides[key] === false) result.delete(key);
  }
  return capabilityCodes.filter(key => result.has(key));
}

async function verifiedBillingGrant(supabase:SupabaseClient,businessId:string,entitlement:CurrentEntitlement|null,at:Date) {
  if (!entitlement || entitlement.source !== "billing_sync") return true;
  // Subscription rows are owner-readable. Use the server client for staff access
  // after the caller has resolved the workspace, always scoped to that business.
  const db=getSupabaseAdmin() ?? supabase;
  const {data,error}=await db.from("business_platform_subscriptions")
    .select("status,stripe_subscription_id").eq("business_id",businessId).maybeSingle();
  const expected=entitlement.metadata?.stripe_subscription_id;
  return !error && typeof expected==="string" && data?.stripe_subscription_id===expected &&
    (data.status==="active" || data.status==="trialing" ||
      (data.status==="past_due" && effectiveStatus(entitlement,at)==="grace_period"));
}

export async function getEntitlementSummary(
  supabase: SupabaseClient,
  businessId: string,
  at = new Date(),
): Promise<EntitlementSummary> {
  const {entitlement, snapshot, lifecycleFallback} = await getEffectiveEntitlement(supabase, businessId);
  if (!entitlement) {
    return { entitlement: null, effectiveStatus: null, name: null, capabilities: [], limits: {} };
  }
  if (!(await verifiedBillingGrant(supabase,businessId,entitlement,at)))
    return {entitlement,effectiveStatus:null,name:null,capabilities:[],limits:{}};
  const code = isEntitlementCode(entitlement.entitlement_key) ? entitlement.entitlement_key : null;
  const definition = code ? entitlementCatalog[code] : null;
  return {
    entitlement,
    effectiveStatus: effectiveStatus(entitlement, at),
    name: definition?.name ?? null,
    capabilities: ["active","grace_period"].includes(effectiveStatus(entitlement,at)) ? applyCapabilityOverrides(definition?.capabilities ?? [], snapshot.overrides ?? {}) : [],
    lifecycleFallback, suspended: snapshot.suspended, complimentary: snapshot.complimentary, complimentaryEndsAt: snapshot.grant_ends_at,
    limits: definition?.limits ?? {},
  };
}

export async function getCapabilityAccess(
  supabase: SupabaseClient,
  businessId: string,
  capability: CapabilityCode,
  options: { at?: Date; currentUsage?: number | null } = {},
) {
  const {entitlement, snapshot} = await getEffectiveEntitlement(supabase, businessId);
  if (!(await verifiedBillingGrant(supabase,businessId,entitlement,options.at ?? new Date())))
    return {...evaluateCapability(null,capability,options.at),reason:"evaluation_failed" as const};
  const result = evaluateCapability(
    entitlement,
    capability,
    options.at ?? new Date(),
    options.currentUsage ?? null,
  );
  const override = (overridableCapabilities as readonly string[]).includes(capability) ? snapshot.overrides?.[capability] : undefined;
  if (override === false && result.allowed) return {...result, allowed:false, reason:"capability_not_included" as const};
  if (override === true && result.reason === "capability_not_included" && ["active","grace_period"].includes(result.entitlementStatus ?? ""))
    return {...result, allowed:true, reason:"allowed" as const};
  return result;
}

export async function canAccess(
  supabase: SupabaseClient,
  businessId: string,
  capability: CapabilityCode,
) {
  return (await getCapabilityAccess(supabase, businessId, capability)).allowed;
}

export async function assertCanAccess(
  supabase: SupabaseClient,
  businessId: string,
  capability: CapabilityCode,
) {
  let access;
  try { access = await getCapabilityAccess(supabase, businessId, capability); }
  catch {
    access = {...evaluateCapability(null, capability), reason: "evaluation_failed" as const};
  }
  if (!access.allowed) {
    try {
      const {error:auditError}=await supabase.rpc("record_entitlement_access_denied",{
        p_business_id:businessId,p_capability:capability,p_reason:access.reason,
      });
      if(auditError)console.error("Entitlement denial audit failed",{businessId,capability,code:auditError.code});
    } catch { console.error("Entitlement denial audit unavailable",{businessId,capability}); }
    console.warn("Entitlement capability access denied", {
      businessId,
      capability,
      reason: access.reason,
      entitlementCode: access.entitlementCode,
      entitlementStatus: access.entitlementStatus,
    });
    throw new EntitlementAccessError(access);
  }
  return access;
}

export async function getTenantLimits(supabase: SupabaseClient, businessId: string) {
  return (await getEntitlementSummary(supabase, businessId)).limits;
}

export async function getLimit(
  supabase: SupabaseClient,
  businessId: string,
  limitCode: string,
) {
  const limits = await getTenantLimits(supabase, businessId);
  return limits[limitCode] ?? null;
}

export async function canConsume(
  supabase: SupabaseClient,
  businessId: string,
  limitCode: string,
  currentUsage: number,
  amount = 1,
) {
  const limit = await getLimit(supabase, businessId, limitCode);
  return typeof limit !== "number" || currentUsage + amount <= limit;
}
