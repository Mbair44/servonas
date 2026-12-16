import type { ManifestRow, RentalEquipmentManifest } from "@/lib/rentalEquipmentManifest";

function Checklist({ rows, phase, bookingId, action }: {
  rows: ManifestRow[];
  phase: "loading" | "pickup";
  bookingId?: string;
  action?: (form: FormData) => Promise<void>;
}) {
  const loading = phase === "loading";
  return (
    <div>
      <h3>{loading ? "Loading checklist" : "Pickup checklist"}</h3>
      <ul>
        {rows.map(item => {
          const progress = item[phase];
          const remaining = item.quantity - (progress?.quantity ?? 0);
          const name = item.name ?? (item.catalogName ? `${item.catalogName} (current catalog name)` : "Historical equipment name unavailable");
          return (
            <li key={item.key}>
              {item.imageUrl && <img src={item.imageUrl} alt="" width={48} height={48} loading="lazy" />}
              <strong>{name}: {item.quantity} required</strong>
              <p>
                {progress
                  ? loading
                    ? remaining ? `${progress.quantity} loaded · ${remaining} still needed` : "Fully loaded"
                    : `${progress.quantity} collected · ${remaining} missing · ${progress.damaged} damaged`
                  : loading ? "Loading unconfirmed" : "Collection unconfirmed"}
              </p>
              {!action && progress?.notes && <p>{progress.notes}</p>}
              {action && bookingId && (
                <form className="job-note-action" action={action}>
                  <input type="hidden" name="booking" value={bookingId} />
                  <input type="hidden" name="phase" value={phase} />
                  <input type="hidden" name="equipment" value={item.key} />
                  <input type="hidden" name="required" value={item.quantity} />
                  <label>{loading ? "Quantity loaded" : "Quantity collected"}
                    <input name="quantity" type="number" min={0} max={item.quantity} step={1} required defaultValue={progress?.quantity} />
                  </label>
                  {!loading && <>
                    <label>Damaged among collected
                      <input name="damaged" type="number" min={0} max={item.quantity} step={1} required defaultValue={progress?.damaged ?? 0} />
                    </label>
                    <label>Pickup notes<textarea name="notes" maxLength={1000} defaultValue={progress?.notes ?? ""} /></label>
                  </>}
                  <button className="sv-button sv-secondary">Save {loading ? "loading" : "pickup"}</button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function RentalEquipmentManifestSection({ manifest, action, timeZone, showSetup = true }: {
  manifest: (RentalEquipmentManifest & { bookingId?: string; closedPhases?: Array<"loading" | "pickup">; customerRentalEndsAt?: string | null }) | null;
  action?: (form: FormData) => Promise<void>;
  timeZone: string;
  showSetup?: boolean;
}) {
  if (!manifest) return null;
  return (
    <section className="workspace-panel tech-section job-summary" aria-labelledby="rental-manifest-title">
      <h2 id="rental-manifest-title">Rental equipment manifest</h2>
      {manifest.status === "unavailable" ? (
        <p>Physical equipment details are unavailable for this booking. Verify the required equipment with dispatch.</p>
      ) : <>
        {manifest.pickupAt && <p>Operational pickup starts {new Intl.DateTimeFormat("en-US", {
          dateStyle: "medium", timeStyle: "short", timeZone,
        }).format(new Date(manifest.pickupAt))}</p>}
        {manifest.customerRentalEndsAt && <p>Customer rental ends {new Intl.DateTimeFormat("en-US", {
          dateStyle: "medium", timeStyle: "short", timeZone,
        }).format(new Date(manifest.customerRentalEndsAt))}</p>}
        {!!manifest.electricalDelivery?.length && <div>
          <h3>Delivery electrical requirements</h3>
          <ul>{manifest.electricalDelivery.map((line,index)=><li key={index}>{line}</li>)}</ul>
        </div>}
        {!!manifest.electricalPickup?.length && <div>
          <h3>Pickup electrical collection</h3>
          <ul>{manifest.electricalPickup.map((line,index)=><li key={index}>{line}</li>)}</ul>
        </div>}
        {showSetup && manifest.setup && <div>
          <h3>Setup &amp; teardown — {manifest.setup.purchased ? "Purchased" : "Declined"}</h3>
          {manifest.setup.purchased ? <>
            <p><strong>{manifest.setup.name}</strong></p>
            {manifest.setup.instructions && <p className="tech-prewrap">{manifest.setup.instructions}</p>}
          </> : <p>Deliver and collect eligible equipment stacked.</p>}
          {manifest.setup.equipment.length > 0 && <ul>{manifest.setup.equipment.map(item =>
            <li key={item.key}>{item.name}: {item.quantity}</li>)}</ul>}
        </div>}
        <div><h3>Accepted rentals</h3><ul>{(manifest.acceptedRentals??[]).map((item,index)=>
          <li key={index}>{item.name} × {item.quantity}
            {item.resources.length>0&&<ul>{item.resources.map(resource=><li key={resource.id}>Physical requirement · {resource.name} × {resource.quantity}</li>)}</ul>}
          </li>)}</ul></div>
        <Checklist key={manifest.bookingId} rows={manifest.rows} phase="loading" bookingId={manifest.bookingId} action={manifest.editable && !manifest.closedPhases?.includes("loading") ? action : undefined} />
        <Checklist rows={manifest.rows} phase="pickup" bookingId={manifest.bookingId} action={manifest.editable && !manifest.closedPhases?.includes("pickup") ? action : undefined} />
      </>}
    </section>
  );
}
