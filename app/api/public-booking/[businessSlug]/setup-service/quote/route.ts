import { NextResponse } from "next/server";
import { loadPublicBookingSettings } from "@/app/book/[businessSlug]/loadPublicBookingData";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { calculateSetupServiceFee, groupSetupQuantities, quoteSetupServiceSelection } from "@/lib/rentalSetupService";
import {setupServiceCheckoutEnabledForBusiness,setupServicePerProductSelectionEnabledForBusiness} from "@/lib/setupCheckoutGate";

export async function POST(request: Request, { params }: { params: Promise<{ businessSlug: string }> }) {
  const { businessSlug } = await params;
  const settings = await loadPublicBookingSettings(businessSlug);
  const db = getSupabaseAdmin();
  const headers = { "Cache-Control": "no-store" };
  if (!settings || !db || !setupServiceCheckoutEnabledForBusiness(settings.business_id)) {
    return NextResponse.json({ enabled: false, eligible: false, feeCents: 0 }, { headers });
  }

  try {
    const { items, selectedProductIds } = await request.json() as { items?: { id: string; quantity: number }[]; selectedProductIds?: string[] };
    if (!Array.isArray(items) || !items.length || items.length > 100 ||
        items.some(item => !item || typeof item.id !== "string" || !/^[0-9a-f-]{36}$/i.test(item.id) ||
          !Number.isSafeInteger(item.quantity) || item.quantity < 1) ||
        new Set(items.map(item => item.id)).size !== items.length) {
      return NextResponse.json({ error: "Invalid rental equipment selection." }, { status: 400, headers });
    }
    const [setup, inventory] = await Promise.all([
      db.from("rental_setup_service_settings").select("*").eq("business_id", settings.business_id).maybeSingle(),
      db.from("inventory_items").select("id,category,stock_quantity,allow_quantity")
        .eq("business_id", settings.business_id).eq("active", true).in("id", items.map(item => item.id)),
    ]);
    if (setup.error || inventory.error) throw Error("Setup pricing could not be verified.");
    const rows = new Map(inventory.data?.map(row => [row.id, row]));
    const equipment = items.flatMap(item => {
      const row = rows.get(item.id);
      if (!row || item.quantity > (row.allow_quantity ? row.stock_quantity : 1)) return [];
      return [{ ...item, category: row.category ?? "" }];
    });
    if (equipment.length !== items.length) {
      return NextResponse.json({ error: "Selected rental equipment is unavailable." }, { status: 409, headers });
    }
    const data = setup.data;
    const rule = data ? {
      enabled: Boolean(data.enabled), name: String(data.service_name), description: data.service_description ?? null,
      minimumChargeCents: Number(data.minimum_charge_cents ?? 0),
      pricesByCategory: data.prices_by_category ?? {}, productOverrides: data.product_overrides ?? {},
    } : undefined;
    const perProduct = setupServicePerProductSelectionEnabledForBusiness(settings.business_id);
    if (selectedProductIds !== undefined && (!perProduct || !Array.isArray(selectedProductIds) || selectedProductIds.some(id => typeof id !== "string"))) {
      return NextResponse.json({ error: "Per-product setup selection is unavailable." }, { status: 403, headers });
    }
    const selected = selectedProductIds === undefined ? equipment : equipment.filter(item => selectedProductIds.includes(item.id));
    const quantities = groupSetupQuantities(selected, rule?.productOverrides);
    const current = quoteSetupServiceSelection(rule, { selectedProductIds: selected.map(item => item.id), equipment: equipment.map(item => ({ inventoryItemId: item.id, category: item.category, quantity: item.quantity })) });
    const eligibleEquipment = equipment.filter(item => {
      const override = rule?.productOverrides && Object.hasOwn(rule.productOverrides, item.id) ? rule.productOverrides[item.id] : undefined;
      const rate = override === undefined ? rule?.pricesByCategory[item.category] : override;
      return rate !== undefined && rate !== null && Number.isSafeInteger(rate) && rate >= 0;
    });
    const eligibleProducts = quoteSetupServiceSelection(rule, { selectedProductIds: eligibleEquipment.map(item => item.id), equipment: eligibleEquipment.map(item => ({ inventoryItemId: item.id, category: item.category, quantity: item.quantity })) }).selectedProducts;
    return NextResponse.json({ enabled: Boolean(rule?.enabled), ...calculateSetupServiceFee(rule, quantities), eligibleProducts, selectedProducts: current.selectedProducts, minimumChargeAdjustmentCents: current.minimumChargeAdjustmentCents }, { headers });
  } catch {
    return NextResponse.json({ error: "Setup pricing could not be verified." }, { status: 503, headers });
  }
}
