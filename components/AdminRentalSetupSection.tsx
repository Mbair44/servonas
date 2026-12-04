import { readAcceptedRentalSetup } from "@/lib/rentalSetupService";
import { canManageCustomers } from "@/lib/access";

type BookingItem = {
  inventory_item_id: string;
  item_name_snapshot: string | null;
  inventory_items: { name: string } | { name: string }[] | null;
};

export function AdminRentalSetupSection({ taxSnapshot, bookingItems, role }: {
  taxSnapshot: unknown;
  bookingItems: readonly BookingItem[] | null | undefined;
  role: string;
}) {
  const setup = readAcceptedRentalSetup(taxSnapshot);
  if (!setup) return null;
  const { selected: purchased, feeCents } = setup;
  const quantities = setup.equipment.map(({ key, quantity }) => {
    const item = bookingItems?.find(item => item.inventory_item_id === key);
    const inventory = item?.inventory_items;
    const inventoryName = Array.isArray(inventory) ? inventory[0]?.name : inventory?.name;
    return { key, name: item?.item_name_snapshot || inventoryName || key, quantity };
  });

  return (
    <section className="workspace-panel job-summary">
      <div className="panel-title">
        <h2>Setup &amp; Teardown — {purchased ? "Purchased" : "Not purchased"}</h2>
      </div>
      {typeof setup.name === "string" && setup.name && <p><strong>{setup.name}</strong></p>}
      {typeof setup.description === "string" && setup.description && <p>{setup.description}</p>}
      {purchased ? (
        <>
          <h3>Equipment requiring setup</h3>
          <ul>{quantities.map(({ key, name, quantity }) => <li key={key}>{name}: {quantity}</li>)}</ul>
          {canManageCustomers(role) && <p>Service charge: ${(feeCents / 100).toFixed(2)}</p>}
        </>
      ) : <p>Deliver and collect eligible equipment stacked.</p>}
    </section>
  );
}
