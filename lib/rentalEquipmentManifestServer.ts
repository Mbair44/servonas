import {electricalOperations,electricalPickupOperations,reconcileOperationalElectrical,legacyElectricalSnapshot} from "./electricalOperations";
import type {ElectricalSnapshot} from "./electricalRequirements";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { buildRentalEquipmentManifest, parseRentalManifestProgress, type RentalEquipmentManifest } from "./rentalEquipmentManifest";

type AuthorizedJob = { businessId: string; jobId: string };
const unavailable = { status: "unavailable" } as const;
const first = <T>(value: T | T[] | null): T | null => Array.isArray(value) ? value[0] ?? null : value;
const image = (value: unknown) => typeof value === "string" && /^(https?:\/\/|\/(?!\/))/i.test(value) ? value : null;

// Call only after the existing job-view or job-mutation authorization succeeds.
// Inventory and booking reads are scoped to the authorized job and tenant.
async function loadAuthorizedRentalManifest(scope: AuthorizedJob) {
  const db = getSupabaseAdmin();
  if (!db) return { manifest: unavailable };
  const { data: booking, error } = await db.from("bookings")
    .select("id,status,tax_snapshot,electrical_snapshot,power_selection,rental_ends_at,booking_items(id,inventory_item_id,quantity,item_name_snapshot,inventory_items(id,name,power_outlets_required,power_instructions)),booking_bundle_selections(bundle_snapshot,selection_snapshot)")
    .eq("business_id", scope.businessId).eq("job_id", scope.jobId).maybeSingle();
  if (error) return { manifest: unavailable };
  if (!booking) return { manifest: null };

  let pickupOperation: { starts_at?: string | null; ends_at?: string | null; schedule_confirmed?: boolean | null } | null = null;
  const closedPhases: Array<"loading" | "pickup"> = [];
  try {
    const { data } = await db.from("rental_operations").select("operation_type,status,starts_at,ends_at,schedule_confirmed")
      .eq("business_id", scope.businessId).eq("job_id", scope.jobId).eq("booking_id", booking.id);
    pickupOperation = data?.find(row => row.operation_type === "pickup") ?? null;
    for (const row of data ?? []) {
      if ((row.status === "completed" || row.status === "canceled") && (row.operation_type === "delivery" || row.operation_type === "pickup"))
        closedPhases.push(row.operation_type === "delivery" ? "loading" : "pickup");
    }
  } catch {
    // Older read-only fixtures may not expose the optional operation projection.
  }
  const [allocations, banners, generators, progress] = await Promise.all([
    db.from("booking_inventory_reservations").select("booking_item_id,listing_inventory_item_id,resource_inventory_item_id,quantity,resource_name_snapshot")
      .eq("business_id", scope.businessId).eq("booking_id", booking.id).not("booking_item_id","is",null),
    db.from("booking_themed_banner_reservations").select("banner_id,catalog_id,quantity,name_snapshot")
      .eq("business_id", scope.businessId).eq("booking_id", booking.id),
    db.from("job_addons").select("catalog_id,name_snapshot,quantity,job_addon_catalog!inner(is_power_generator,image_url)")
      .eq("business_id", scope.businessId).eq("booking_id", booking.id)
      .eq("job_addon_catalog.business_id", scope.businessId).eq("job_addon_catalog.is_power_generator", true),
    db.from("rental_manifest_progress").select("equipment_key,equipment_quantity,phase,quantity,damaged,notes")
      .eq("business_id", scope.businessId).eq("job_id", scope.jobId).eq("booking_id", booking.id),
  ]);
  if ([allocations,banners,generators,progress].some(result => result.error)) return { manifest: unavailable };

  const items = booking.booking_items ?? [];
  const inventoryIds = [...new Set(allocations.data?.length
    ? allocations.data.map(row => row.resource_inventory_item_id)
    : items.map(row => row.inventory_item_id))];
  const catalogIds = [...new Set(banners.data?.map(row => row.catalog_id) ?? [])];
  const [inventory, catalog] = await Promise.all([
    inventoryIds.length ? db.from("inventory_items").select("id,name,image_url")
      .eq("business_id", scope.businessId).in("id", inventoryIds) : { data: [] },
    catalogIds.length ? db.from("job_addon_catalog").select("id,image_url")
      .eq("business_id", scope.businessId).in("id", catalogIds) : { data: [] },
  ]);
  const photos = new Map<string,string>();
  for (const row of inventory.data ?? []) {
    const url = image(row.image_url);
    if (url) photos.set(row.id,url);
  }
  const bannerPhotos = new Map(catalog.data?.map(row => [row.id,image(row.image_url)]));
  const bundle = first(booking.booking_bundle_selections);
  const manifest = buildRentalEquipmentManifest({
    items, allocations: allocations.data ?? [], bundle: bundle?.bundle_snapshot, selection: bundle?.selection_snapshot,
    accessories: [
      ...(banners.data ?? []).map(row => ({
        kind: "banner" as const, identifier: row.banner_id, name: row.name_snapshot, quantity: row.quantity,
        imageUrl: bannerPhotos.get(row.catalog_id) ?? null,
      })),
      ...(generators.data ?? []).map(row => ({
        kind: "generator" as const, identifier: row.catalog_id, name: row.name_snapshot, quantity: row.quantity,
        imageUrl: image(first(row.job_addon_catalog)?.image_url),
      })),
    ],
    photos, catalogNames: new Map((inventory.data ?? []).map(row => [row.id,row.name])), progress: (progress.data ?? []).flatMap(row => row.phase === "loading" || row.phase === "pickup"
      ? [{ ...row, phase: row.phase }] : []),
    taxSnapshot: booking.tax_snapshot,
    pickupAt: pickupOperation?.schedule_confirmed ? pickupOperation.ends_at ?? null : null,
    editable: ["confirmed", "paid"].includes(booking.status),
  });
  if (manifest.status === "ready") {
    const electrical = booking.electrical_snapshot
      ? reconcileOperationalElectrical(booking.electrical_snapshot as unknown as ElectricalSnapshot, items)
      : legacyElectricalSnapshot(items,booking.power_selection,Boolean(generators.data?.length));
    manifest.electricalDelivery = electricalOperations(electrical);
    manifest.electricalPickup = electricalPickupOperations(electrical);
  }
  return { manifest, bookingId: booking.id, db, closedPhases, customerRentalEndsAt: booking.rental_ends_at };
}

export async function readAuthorizedRentalManifest(scope: AuthorizedJob): Promise<(RentalEquipmentManifest & { bookingId?: string; closedPhases?: Array<"loading" | "pickup">; customerRentalEndsAt?: string | null }) | null> {
  const {manifest,bookingId,closedPhases,customerRentalEndsAt}=await loadAuthorizedRentalManifest(scope);
  return manifest && { ...manifest, bookingId, closedPhases, customerRentalEndsAt };
}

export async function saveAuthorizedRentalManifestProgress(scope: AuthorizedJob & { userId: string }, form: FormData) {
  const { manifest, bookingId, db } = await loadAuthorizedRentalManifest(scope);
  const observation = parseRentalManifestProgress(manifest, form);
  if (!db || !bookingId || !observation || form.get("booking") !== bookingId) return false;
  const operationType = observation.phase === "loading" ? "delivery" : "pickup";
  const { data: operation, error: operationError } = await db.from("rental_operations")
    .select("status").eq("business_id", scope.businessId).eq("job_id", scope.jobId)
    .eq("booking_id", bookingId).eq("operation_type", operationType).maybeSingle();
  if (operationError || operation?.status === "completed" || operation?.status === "canceled") {
    console.error("Rental manifest operation is unavailable", { code: operationError?.code, jobId: scope.jobId, operationType });
    return false;
  }
  const { error } = await db.from("rental_manifest_progress").upsert({
    ...observation, business_id: scope.businessId, job_id: scope.jobId, booking_id: bookingId,
    updated_by: scope.userId, updated_at: new Date().toISOString(),
  }, { onConflict: "business_id,job_id,booking_id,phase,equipment_key" });
  if (error) console.error("Rental manifest save failed", { code: error.code, message: error.message, details: error.details, hint: error.hint, jobId: scope.jobId, operationType });
  return !error;
}
