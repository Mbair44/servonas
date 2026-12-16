import { NextResponse } from "next/server";
import { loadPublicBookingSettings } from "@/app/book/[businessSlug]/loadPublicBookingData";
import { mixedPackageCheckoutEnabled,standalonePackageCheckoutEnabled } from "@/lib/mixedCheckoutGate";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {setupServiceCheckoutEnabledForBusiness,setupServicePerProductSelectionEnabledForBusiness} from "@/lib/setupCheckoutGate";

export async function GET(_request: Request, { params }: { params: Promise<{ businessSlug: string }> }) {
  const { businessSlug } = await params;
  const settings = await loadPublicBookingSettings(businessSlug);
  const db = getSupabaseAdmin();
  const headers = { "Cache-Control": "no-store" };
  if (!settings || !db) return NextResponse.json({ enabled: false, allowPackageSetup: false, perProductSelectionEnabled: false, mixedCheckoutEnabled: false, standalonePackageCheckoutEnabled: false }, { headers });

  const mixedCheckoutEnabled = mixedPackageCheckoutEnabled(settings.business_id);
  const standalonePackageCheckoutEnabledForTenant=standalonePackageCheckoutEnabled(settings.business_id);
  const setupEnabled = setupServiceCheckoutEnabledForBusiness(settings.business_id);
  const perProductSelectionEnabled = setupServicePerProductSelectionEnabledForBusiness(settings.business_id);
  const { data } = setupEnabled
    ? await db.from("rental_setup_service_settings").select("enabled,service_name,service_description,minimum_charge_cents,allow_package_setup")
      .eq("business_id", settings.business_id).maybeSingle()
    : { data: null };
  return NextResponse.json({
    enabled: Boolean(data?.enabled), name: data?.service_name ?? "", description: data?.service_description ?? null, minimumChargeCents: Number(data?.minimum_charge_cents ?? 0), allowPackageSetup: data?.allow_package_setup === true,
    perProductSelectionEnabled, mixedCheckoutEnabled, standalonePackageCheckoutEnabled: standalonePackageCheckoutEnabledForTenant,
  }, { headers });
}
