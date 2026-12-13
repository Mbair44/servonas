import { readAcceptedRentalSetup } from "./rentalSetupService.ts";

export type PaidRentalFulfillmentSteps={
 confirmBooking:()=>Promise<void>;
 confirmItems:()=>Promise<void>;
 ensureJob:()=>Promise<string>;
 saveFinalPaymentAuthorization:()=>Promise<void>;
};

export async function fulfillPaidRentalBooking(steps:PaidRentalFulfillmentSteps){
 await steps.confirmBooking();
 await steps.confirmItems();
 const jobId=await steps.ensureJob();
 await steps.saveFinalPaymentAuthorization();
 return jobId;
}

export function acceptedSetupDepositState(
 booking: {
  tax_snapshot: unknown; status: string; total_cents: number; deposit_cents: number;
  discount_cents: number; amount_paid_cents: number | null; stripe_checkout_session_id: string | null;
 },
 payment: { sessionId: string; totalCents: number; depositCents: number; discountCents: number; currency: string | null },
) {
 if (!readAcceptedRentalSetup(booking.tax_snapshot)) return "legacy";
 if (payment.currency?.toUpperCase() !== "USD" ||
     (booking.stripe_checkout_session_id && payment.sessionId !== booking.stripe_checkout_session_id) ||
     payment.totalCents !== booking.total_cents || payment.depositCents !== booking.deposit_cents ||
     payment.discountCents !== booking.discount_cents || payment.depositCents <= 0) {
  throw Error("Stripe payment does not reconcile with the accepted setup booking.");
 }
 if (booking.status === "pending_payment") return "confirm";
 if (booking.stripe_checkout_session_id === payment.sessionId &&
     ["confirmed", "paid", "completed"].includes(booking.status) &&
     Number(booking.amount_paid_cents) >= booking.deposit_cents) return "replay";
 throw Error("The accepted setup booking cannot be confirmed in its current state.");
}
