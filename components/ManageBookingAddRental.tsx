"use client";
import { publicMoney } from "@/lib/publicBookingNumbers";
import { useState } from "react";
const money = publicMoney;
export function ManageBookingAddRental({
  token,
  eligible,
}: {
  token: string;
  eligible: boolean;
}) {
  const [open, setOpen] = useState(false),
    [items, setItems] = useState<any[]>([]),
    [selected, setSelected] = useState<Record<string, any>>({}),
    [setupProductIds, setSetupProductIds] = useState<string[]>([]),
    [preview, setPreview] = useState<any>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false);
  if (!eligible) return null;
  const payload = () =>
    Object.entries(selected)
      .filter(([, v]: any) => v.quantity > 0)
      .map(([inventoryItemId, v]: any) => ({
        inventoryItemId,
        quantity: v.quantity,
        options: v.options || [],
      }));
  const request = async (path: string, body?: unknown) => {
    const r = await fetch(
        `/api/manage-booking/${token}/amendments/${path}`,
        body
          ? {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(body),
            }
          : { cache: "no-store" },
      ),
      d = await r.json().catch(()=>null);
    if (!r.ok||!d) throw new Error(d?.error||"The booking service could not complete this request. Please try again or contact the business.");
    return d;
  };
  const load = async () => {
    setOpen(true);
    setLoading(true);
    setError("");
    try {
      setItems((await request("items")).items ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load rentals.");
    } finally {
      setLoading(false);
    }
  };
  const review = async () => {
    setLoading(true);
    setError("");
    try {
      if(setupProductIds.length)throw new Error("Rental and setup changes must be reviewed separately. Remove the setup selections to review these rentals.");
      const result=await request("preview", { items: payload() });
      if(!result?.newTotals)throw new Error("The preview could not be prepared. Please try again or contact the business.");
      setPreview(result);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not review this change.",
      );
    } finally {
      setLoading(false);
    }
  };
  const stage = async () => {
    setLoading(true);
    setError("");
    try {
      const d = await request("stage", {
        items: payload(),
        idempotencyKey: crypto.randomUUID(),
      });
      if (d.checkoutUrl) window.location.assign(d.checkoutUrl);
      else window.location.reload();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not update your booking.",
      );
    } finally {
      setLoading(false);
    }
  };
  return (
    <div className="manage-booking-amendment">
      <button className="button secondary" type="button" onClick={load}>
        Add another rental
      </button>
      {open && (
        <div className="manage-booking-amendment-panel">
          {!preview ? (
            <>
              <header>
                <strong>Add rentals</strong>
                <button className="text-button" onClick={() => setOpen(false)}>
                  Close
                </button>
              </header>
              {loading ? (
                <p>Loading available rentals…</p>
              ) : (
                items.map((item) => {
                  const value = selected[item.id] ?? {
                    quantity: 0,
                    options: [],
                  };
                  return (
                    <article key={item.id}>
                      <img src={item.image_url || ""} alt="" />
                      <div>
                        <strong>{item.name}</strong>
                        <span>{money(item.daily_price_cents)}</span>
                        {(item.inventory_item_specifications ?? [])
                          .filter((s: any) => s.is_public)
                          .map((s: any) => (
                            <small key={s.label}>
                              {s.label}: {s.value}
                            </small>
                          ))}
                        {(item.inventory_item_booking_options ?? []).map(
                          (option: any) => (
                            <label key={option.id}>
                              {option.name}
                              {option.required ? " *" : ""}
                              <select
                                onChange={(e) =>
                                  setSelected((current) => ({
                                    ...current,
                                    [item.id]: {
                                      ...value,
                                      options: [
                                        ...value.options.filter(
                                          (x: any) => x.optionId !== option.id,
                                        ),
                                        ...(e.target.value
                                          ? [
                                              {
                                                optionId: option.id,
                                                choiceId: e.target.value,
                                              },
                                            ]
                                          : []),
                                      ],
                                    },
                                  }))
                                }
                              >
                                <option value="">Choose…</option>
                                {(
                                  option.inventory_item_booking_option_choices ??
                                  []
                                ).map((choice: any) => (
                                  <option key={choice.id} value={choice.id}>
                                    {choice.label}
                                  </option>
                                ))}
                              </select>
                            </label>
                          ),
                        )}
                        <label>
                          Quantity
                          <select
                            value={value.quantity}
                            onChange={(e) => {
                              const quantity=Number(e.target.value);
                              setSelected((current) => ({
                                ...current,
                                [item.id]: {...value,quantity},
                              }));
                              if(!quantity)setSetupProductIds(current=>current.filter(id=>id!==item.id));
                            }}
                          >
                            {Array.from(
                              {
                                length:
                                  Math.max(1, Number(item.availableQuantity)) +
                                  1,
                              },
                              (_, i) => (
                                <option key={i} value={i}>
                                  {i}
                                </option>
                              ),
                            )}
                          </select>
                        </label>
                        {item.setup?.eligible ? (
                          <label>
                            <input
                              type="checkbox"
                              checked={setupProductIds.includes(item.id)}
                              onChange={(e) =>
                                setSetupProductIds((current) =>
                                  e.target.checked
                                    ? [...current, item.id]
                                    : current.filter((id) => id !== item.id),
                                )
                              }
                            />
                            Setup for all selected units · {item.setup.complimentary ? "Complimentary" : money(item.setup.unitRateCents)}
                            {item.setup.minimumChargeCents > 0 ? ` · minimum ${money(item.setup.minimumChargeCents)}` : ""}
                          </label>
                        ) : null}
                      </div>
                    </article>
                  );
                })
              )}
              <button
                className="button"
                disabled={loading || !payload().length}
                onClick={review}
              >
                Review changes
              </button>
            </>
          ) : (
            <>
              <h3>Review your changes</h3>
              <div className="manage-booking-amendment-review">
                {preview.electricalImpact && preview.electricalImpact.state!=="nonpowered" && <div>
                  <h3>Electrical impact</h3>
                  <p>Configured devices · {preview.electricalImpact.deviceCount??"Unverified"}</p>
                  <p>{preview.electricalImpact.coverage}</p>
                  {preview.electricalImpact.officeReview && <p>Office electrical review required.</p>}
                </div>}
                {preview.setupAmendment ? <>
                  <p><span>Original setup</span><b>{money(preview.setupAmendment.original.feeCents)}</b></p>
                  <p><span>Revised setup</span><b>{money(preview.setupAmendment.proposed.feeCents)}</b></p>
                  <p><span>Setup minimum adjustment</span><b>{money(preview.setupAmendment.proposed.minimumChargeAdjustmentCents)}</b></p>
                  <p><span>Setup financial difference</span><b>{money(preview.setupAmendment.feeDifferenceCents)}</b></p>
                  {preview.setupAmendment.acceptanceRequired ? <p role="alert">Customer acceptance is required before this amendment can be committed.</p> : null}
                </> : null}
                {[
                  [
                    "Added rental(s)",
                    (preview.added ?? []).reduce(
                      (s: number, i: any) => s + Number(i.lineTotalCents || 0),
                      0,
                    ),
                  ],
                  [
                    "Discount adjustment",
                    Number(preview.oldTotals.discount_cents) -
                      Number(preview.newTotals.discount_cents),
                  ],
                  [
                    "Tax adjustment",
                    Number(preview.newTotals.tax_cents) -
                      Number(preview.oldTotals.tax_cents),
                  ],
                  ["New booking total", preview.newTotals.total_cents],
                  ["Already paid", preview.booking.amount_paid_cents],
                  ["Due now", preview.requiredPaymentCents],
                  ["Remaining balance", preview.remainingBalanceCents],
                ].map(([label, value]: any) => (
                  <p key={label}>
                    {label}
                    <b>{money(value)}</b>
                  </p>
                ))}
              </div>
              <button className="button" disabled={loading} onClick={stage}>
                {preview.requiredPaymentCents > 0
                  ? `Pay ${money(preview.requiredPaymentCents)} & add to booking`
                  : "Add to booking"}
              </button>
              <button
                className="button secondary"
                disabled={loading}
                onClick={() => setPreview(null)}
              >
                Back
              </button>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
