import { readAcceptedRentalSetup } from "./rentalSetupService.ts";

export type ManifestEquipment = {
  key: string;
  identifier: string;
  name: string | null;
  catalogName: string | null;
  quantity: number;
  imageUrl: string | null;
};

type BookingItem = { id: string; inventory_item_id: string; quantity: number; item_name_snapshot: string | null };
type Allocation = {
  booking_item_id: string; listing_inventory_item_id: string; resource_inventory_item_id: string;
  quantity: number; resource_name_snapshot: string | null;
};
type Accessory = { identifier: string; kind: "banner" | "generator"; name: string | null; quantity: number; imageUrl: string | null };
type Progress = { equipment_key: string; equipment_quantity: number; phase: "loading" | "pickup"; quantity: number; damaged: number; notes: string };
export type ManifestProgress = Pick<Progress, "quantity" | "damaged" | "notes">;
export type ManifestRow = ManifestEquipment & { loading: ManifestProgress | null; pickup: ManifestProgress | null };
export type RentalEquipmentManifest =
  | { status: "unavailable" }
  | { status: "ready"; rows: ManifestRow[]; acceptedRentals?: Array<{id:string;name:string;quantity:number;resources:Array<{id:string;name:string;quantity:number}>}>; setup: ReturnType<typeof operationalSetup>; electricalDelivery?:string[]; electricalPickup?:string[]; pickupAt: string | null; editable: boolean };

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const positive = (quantity: unknown): quantity is number =>
  typeof quantity === "number" && Number.isSafeInteger(quantity) && quantity > 0;
const label = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : null;

function acceptedMixedItems(bundle: Record<string, unknown>, selection: Record<string, unknown>) {
  if (!Array.isArray(bundle.packages) || !bundle.packages.length || !Array.isArray(selection.direct)) return null;
  const expected = new Map<string, { name: string; quantity: number }>();
  function include(line: Record<string, unknown>, multiplier: number) {
    const id = label(line.inventoryItemId), name = label(line.name);
    if (!id || !name || !positive(line.quantity) || !positive(line.quantity * multiplier)) return false;
    const quantity = (expected.get(id)?.quantity ?? 0) + line.quantity * multiplier;
    if (!positive(quantity)) return false;
    expected.set(id, { name: expected.get(id)?.name ?? name, quantity });
    return true;
  }
  for (const entry of selection.direct) if (!include(object(entry), 1)) return null;
  for (const entry of bundle.packages) {
    const pkg = object(entry);
    const quantity = pkg.quantity;
    if (!positive(quantity) || !Array.isArray(pkg.components) || !pkg.components.length ||
        !pkg.components.every(component => include(object(component), quantity))) return null;
  }
  return expected;
}

export function buildRentalEquipmentManifest(input: {
  items: BookingItem[]; allocations: Allocation[]; bundle: unknown; selection: unknown;
  accessories: Accessory[]; photos: Map<string, string>; catalogNames?: Map<string, string>; progress: Progress[];
  taxSnapshot: unknown; pickupAt: string | null; editable: boolean;
}): RentalEquipmentManifest {
  const unavailable = { status: "unavailable" } as const;
  if (!input.items.length || input.items.some(item => !positive(item.quantity) || !item.inventory_item_id)) return unavailable;
  const bundle = object(input.bundle);
  const names = new Map<string, string>();
  if (bundle.version === 2) {
    const accepted = acceptedMixedItems(bundle, object(input.selection));
    if (!accepted || !input.allocations.length) return unavailable;
    const quantities = new Map<string, number>();
    for (const item of input.items) quantities.set(item.inventory_item_id, (quantities.get(item.inventory_item_id) ?? 0) + item.quantity);
    if (quantities.size !== accepted.size) return unavailable;
    for (const [id, entry] of accepted) {
      if (quantities.get(id) !== entry.quantity) return unavailable;
      names.set(id, entry.name);
    }
  }
  for (const item of input.items) {
    const name = label(item.item_name_snapshot);
    if (name && !names.has(item.inventory_item_id)) names.set(item.inventory_item_id, name);
  }

  const equipment = new Map<string, ManifestEquipment>();
  function add(key: string, identifier: string, name: string | null, quantity: number, imageUrl: string | null) {
    const current = equipment.get(key);
    const required = (current?.quantity ?? 0) + quantity;
    if (!identifier || !positive(quantity) || !positive(required)) return false;
    const acceptedName = current?.name ?? name;
    equipment.set(key, {
      key, identifier, name: acceptedName, quantity: required, imageUrl,
      catalogName: !acceptedName && key.startsWith("inventory:") ? input.catalogNames?.get(identifier) ?? null : null,
    });
    return true;
  }

  if (input.allocations.length) {
    const items = new Map(input.items.map(item => [item.id, item]));
    const covered = new Set<string>();
    const allocationKeys = new Map<string, number>();
    for (const allocation of [...input.allocations].sort((a,b) => a.booking_item_id.localeCompare(b.booking_item_id))) {
      const item = items.get(allocation.booking_item_id);
      if (!item || item.inventory_item_id !== allocation.listing_inventory_item_id) return unavailable;
      const id = allocation.resource_inventory_item_id;
      const allocationKey = `${allocation.booking_item_id}:${id}`;
      const previousQuantity = allocationKeys.get(allocationKey);
      // The ledger permits one row per booking item and physical resource.
      // Repeated projections must never double the employee checklist.
      if (previousQuantity !== undefined) {
        if (previousQuantity !== allocation.quantity) return unavailable;
        continue;
      }
      allocationKeys.set(allocationKey, allocation.quantity);
      if (!add(`inventory:${id}`, id, label(allocation.resource_name_snapshot) ?? names.get(id) ?? null,
        allocation.quantity, input.photos.get(id) ?? null)) return unavailable;
      covered.add(item.id);
    }
    if (covered.size !== items.size) return unavailable;
  } else {
    // Historical standalone and legacy bundle writers saved expanded booking items.
    for (const item of input.items) {
      const id = item.inventory_item_id;
      const name = names.get(id);
      if (!add(`inventory:${id}`, id, name ?? null, item.quantity, input.photos.get(id) ?? null)) return unavailable;
    }
  }

  for (const accessory of input.accessories) {
    if (!add(`${accessory.kind}:${accessory.identifier}`, accessory.identifier, accessory.name,
      accessory.quantity, accessory.imageUrl)) return unavailable;
  }

  const saved = new Map(input.progress.map(row => [`${row.phase}:${row.equipment_key}`, row]));
  const rows = [...equipment.values()].sort((a,b) => (a.name ?? a.identifier).localeCompare(b.name ?? b.identifier))
    .map(item => {
      const forPhase = (phase: Progress["phase"]) => {
        const row = saved.get(`${phase}:${item.key}`);
        return row && row.equipment_quantity === item.quantity
          ? { quantity: row.quantity, damaged: row.damaged, notes: row.notes } : null;
      };
      return { ...item, loading: forPhase("loading"), pickup: forPhase("pickup") };
    });
  const acceptedRentals = input.items.map(item => ({
    id:item.inventory_item_id, name:names.get(item.inventory_item_id) ?? "Rental item", quantity:item.quantity,
    resources:[...new Map(input.allocations.filter(a=>a.booking_item_id===item.id)
      .map(a=>[a.resource_inventory_item_id,{id:a.resource_inventory_item_id,
        name:label(a.resource_name_snapshot) ?? names.get(a.resource_inventory_item_id) ?? "Physical resource",
        quantity:a.quantity}])).values()],
  }));
  return { status: "ready", rows, acceptedRentals, setup: operationalSetup(input.taxSnapshot, names), pickupAt: input.pickupAt, editable: input.editable };
}

export function operationalSetup(snapshot: unknown, names: ReadonlyMap<string, string>) {
  const setup = readAcceptedRentalSetup(snapshot);
  if (!setup) return null;
  return {
    purchased: setup.selected, name: setup.name, instructions: setup.description,
    equipment: setup.equipment.map(({key, quantity}) => ({ key, name: names.get(key) ?? key, quantity })),
  };
}

export function parseRentalManifestProgress(manifest: RentalEquipmentManifest | null, form: FormData) {
  if (manifest?.status !== "ready" || !manifest.editable) return null;
  const phase = form.get("phase"), key = form.get("equipment");
  if (phase !== "loading" && phase !== "pickup") return null;
  const item = manifest.rows.find(row => row.key === key);
  if (!item || form.get("required") !== String(item.quantity)) return null;
  const parseCount = (field: string) => {
    const value = form.get(field);
    return typeof value === "string" && /^\d{1,12}$/.test(value) ? Number(value) : NaN;
  };
  const quantity = parseCount("quantity"), damaged = phase === "pickup" ? parseCount("damaged") : 0;
  const notes = phase === "pickup" ? form.get("notes") : "";
  if (!Number.isSafeInteger(quantity) || quantity > item.quantity ||
      !Number.isSafeInteger(damaged) || damaged > quantity || typeof notes !== "string" || notes.length > 1000) return null;
  return { equipment_key: item.key, equipment_quantity: item.quantity, phase, quantity, damaged, notes: notes.trim() };
}
