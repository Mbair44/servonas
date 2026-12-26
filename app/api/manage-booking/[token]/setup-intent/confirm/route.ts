import {canReplaceScheduledCard} from "@/lib/bookingManage/scheduledCardConsent";
import {assertLegacyBookingChange} from "@/lib/rentalBookingPresentation";
import { NextResponse } from "next/server";
import { resolveBookingManageToken } from "@/lib/bookingManage/tokens";
import {authoritativeBookingBalance} from "@/lib/financial/rentalCompletionBalance";
import { stripeClient } from "@/lib/stripeConnect";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

const valueId = (value: string | { id: string } | null) => typeof value === "string" ? value : value?.id ?? null;
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const access = await resolveBookingManageToken(token);
  const body = await request.json().catch(() => null);
  const setupIntentId = typeof body?.setupIntentId === "string" ? body.setupIntentId : null;
  const db = getSupabaseAdmin();
  if (!access || !setupIntentId || !db) return NextResponse.json({ error: "Unable to update the payment method." }, { status: 404 });
 try{await assertLegacyBookingChange(db,access.business_id,access.booking_id);}catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Booking changes are unavailable."},{status:409});}
  const { data: booking } = await db.from("bookings").select("id,business_id,stripe_customer_id,status,total_cents,amount_paid_cents,refunded_cents,balance_due_cents,updated_at,final_payment_authorized_at,final_payment_authorization_version,balance_charge_scheduled_for").eq("id", access.booking_id).eq("business_id", access.business_id).maybeSingle();
  const { data: account } = booking ? await db.from("business_payment_accounts").select("provider_account_id,charges_enabled").eq("business_id", booking.business_id).eq("provider", "stripe").maybeSingle() : { data: null };
  if (!booking || !booking.stripe_customer_id || !account?.provider_account_id || !account.charges_enabled) return NextResponse.json({ error: "Unable to update the payment method." }, { status: 409 });
  if(!canReplaceScheduledCard(booking))return NextResponse.json({error:"Scheduled payment authorization is no longer current."},{status:409});
  if(!["pending_payment","paid","confirmed","completed"].includes(booking.status)||authoritativeBookingBalance(booking.total_cents,booking.amount_paid_cents,booking.balance_due_cents)<=0)return NextResponse.json({error:"This booking cannot update its payment method."},{status:409});
  try {
    const setupIntent = await stripeClient().setupIntents.retrieve(setupIntentId, {}, { stripeAccount: account.provider_account_id });
    const paymentMethodId = valueId(setupIntent.payment_method);
    const metadata = setupIntent.metadata ?? {};
    if (setupIntent.status !== "succeeded" || !paymentMethodId || valueId(setupIntent.customer) !== booking.stripe_customer_id || metadata.booking_id !== booking.id || metadata.business_id !== booking.business_id || metadata.payment_kind !== "scheduled_payment_method_update" || metadata.scheduled_consent!=="true" || metadata.booking_revision!==booking.updated_at || metadata.amount_cents!==String(booking.balance_due_cents)) return NextResponse.json({ error: "Unable to update the payment method." }, { status: 409 });
    const paymentMethod = await stripeClient().paymentMethods.retrieve(paymentMethodId, { stripeAccount: account.provider_account_id });
    if(paymentMethod.type!=="card"||valueId(paymentMethod.customer)!==booking.stripe_customer_id)return NextResponse.json({error:"Unable to update the payment method."},{status:409});
    const { data:updated,error } = await db.from("bookings").update({ stripe_payment_method_id: paymentMethodId }).eq("id", booking.id).eq("business_id", booking.business_id).eq("updated_at",booking.updated_at).select("id").maybeSingle();
    if(!updated)return NextResponse.json({error:"The booking changed. Please review its authorization."},{status:409});
    if (error) throw error;
    return NextResponse.json({ ok: true, brand: paymentMethod.card?.brand ?? null, last4: paymentMethod.card?.last4 ?? null });
  } catch {
    return NextResponse.json({ error: "Unable to update the payment method." }, { status: 502 });
  }
}
