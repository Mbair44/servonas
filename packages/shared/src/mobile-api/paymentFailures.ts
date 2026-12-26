import {z} from "zod";
import {mobileSuccessEnvelopeSchema} from "./common";
const id=z.string().uuid();
export const mobilePaymentFailuresSchema=z.object({
 summary:z.object({bookings:z.number().int().nonnegative(),balanceCents:z.number().int().nonnegative()}),
 failures:z.array(z.object({bookingId:id,jobId:id,reference:z.string().nullable(),balanceCents:z.number().int().nonnegative(),
  reason:z.string(),verifiedAt:z.string()})),
 uncertain:z.array(z.object({jobId:id,status:z.string()}))
});
export const mobilePaymentFailuresResponseSchema=mobileSuccessEnvelopeSchema(mobilePaymentFailuresSchema);
export type MobilePaymentFailures=z.infer<typeof mobilePaymentFailuresSchema>;
