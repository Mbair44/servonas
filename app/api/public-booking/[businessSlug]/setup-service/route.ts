import { NextResponse } from "next/server";
import { loadPublicBookingSettings } from "@/app/book/[businessSlug]/loadPublicBookingData";
import { mixedPackageCheckoutEnabled,standalonePackageCheckoutEnabled } from "@/lib/mixedCheckoutGate";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {setupServiceCheckoutEnabledForBusiness} from "@/lib/setupCheckoutGate";

export async function GET(_request: Request, { params }: { params: Promise<{ businessSlug: string }> }) {
  const { businessSlug } = await params;
  const settings = await loadPublicBookingSettings(businessSlug);
  const db = getSupabaseAdmin();
  const headers = { "Cache-Control": "no-store" };
  if (!settings || !db) return NextResponse.json({ enabled: false, mixedCheckoutEnabled: false, standalonePackageCheckoutEnabled: false }, { headers });

  const mixedCheckoutEnabled = mixedPackageCheckoutEnabled(settings.business_id);
  const standalonePackageCheckoutEnabledForTenant=standalonePackageCheckoutEnabled(settings.business_id);
  if (!setupServiceCheckoutEnabledForBusiness(settings.business_id)) {
    return NextResponse.json({ enabled: false, mixedCheckoutEnabled, standalonePackageCheckoutEnabled: standalonePackageCheckoutEnabledForTenant }, { headers });
  }
  const { data } = await db.from("rental_setup_service_settings").select("enabled,service_name,service_description")
    .eq("business_id", settings.business_id).maybeSingle();
  return NextResponse.json({
    enabled: Boolean(data?.enabled), name: data?.service_name ?? "", description: data?.service_description ?? null,
    mixedCheckoutEnabled, standalonePackageCheckoutEnabled: standalonePackageCheckoutEnabledForTenant,
  }, { headers });
}
