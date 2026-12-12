import { buildRentalEquipmentManifest, parseRentalManifestProgress } from "../lib/rentalEquipmentManifest.ts";

// Same booking items and physical allocations as jira126_postgres_fixture.sql.
// The database harness consumes these application-generated keys directly.
const booking = buildRentalEquipmentManifest({
  items: [
    { id: "12600000-0000-0000-0000-000000000081", inventory_item_id: "12600000-0000-0000-0000-000000000061", quantity: 2, item_name_snapshot: "Jira 126 Bounce House" },
    { id: "12600000-0000-0000-0000-000000000082", inventory_item_id: "12600000-0000-0000-0000-000000000063", quantity: 1, item_name_snapshot: "Jira 126 Package" },
  ],
  allocations: [
    { booking_item_id: "12600000-0000-0000-0000-000000000081", listing_inventory_item_id: "12600000-0000-0000-0000-000000000061", resource_inventory_item_id: "12600000-0000-0000-0000-000000000061", quantity: 2, resource_name_snapshot: "Jira 126 Bounce House" },
    { booking_item_id: "12600000-0000-0000-0000-000000000082", listing_inventory_item_id: "12600000-0000-0000-0000-000000000063", resource_inventory_item_id: "12600000-0000-0000-0000-000000000061", quantity: 1, resource_name_snapshot: "Jira 126 Bounce House" },
    { booking_item_id: "12600000-0000-0000-0000-000000000082", listing_inventory_item_id: "12600000-0000-0000-0000-000000000063", resource_inventory_item_id: "12600000-0000-0000-0000-000000000062", quantity: 1, resource_name_snapshot: "Jira 126 Bounce House" },
  ],
  bundle: null, selection: null, accessories: [], photos: new Map(), progress: [],
  taxSnapshot: null, pickupAt: null, editable: true,
});
if (booking.status !== "ready" || booking.rows.length !== 2) throw new Error("Jira #126 application manifest fixture is invalid");
for (const row of booking.rows) {
  const form = new FormData();
  form.set("phase", "pickup");
  form.set("equipment", row.key);
  form.set("required", String(row.quantity));
  form.set("quantity", String(row.quantity));
  form.set("damaged", "0");
  form.set("notes", "");
  const progress = parseRentalManifestProgress(booking, form);
  if (!progress) throw new Error(`Application rejected pickup observation for ${row.key}`);
  process.stdout.write(`${progress.equipment_key}\t${progress.quantity}\n`);
}
