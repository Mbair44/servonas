/** Prepared contract. No completion endpoint is enabled in this phase. */
export type RentalReturnItem = { key: string; name: string; quantity: number };
export type RentalReturnContext = {
  bookingId: string;
  manifest: RentalReturnItem[];
  fingerprint: string;
  returned: boolean;
  hasException: boolean;
};
export type RentalReturnItemReport = {
  key: string;
  returned: number;
  damaged: number;
  missing: number;
};
export type RentalReturnSubmission = {
  requestId: string;
  fingerprint: string;
} & (
  | { outcome: "returned"; items?: never }
  | { outcome: "exception"; items: RentalReturnItemReport[] }
);

import {z} from "zod";
import {mobileSuccessEnvelopeSchema,uuidSchema} from "./common.ts";

export const rentalReturnContextSchema=z.object({
  bookingId:uuidSchema,
  manifest:z.array(z.object({key:z.string().min(1),name:z.string().min(1),quantity:z.number().int().positive()}).strict()).max(500),
  fingerprint:z.string().regex(/^[a-f0-9]{32}$/),
  returned:z.boolean(),hasException:z.boolean(),
}).strict();
export const rentalCompletionPreviewResponseSchema=mobileSuccessEnvelopeSchema(z.object({
  enabled:z.boolean(),context:rentalReturnContextSchema.nullable(),
}).strict());
export const rentalCompletionRequestSchema=z.discriminatedUnion("outcome",[
  z.object({requestId:uuidSchema,fingerprint:z.string().regex(/^[a-f0-9]{32}$/),outcome:z.literal("returned")}).strict(),
  z.object({requestId:uuidSchema,fingerprint:z.string().regex(/^[a-f0-9]{32}$/),outcome:z.literal("exception"),
    items:z.array(z.object({key:z.string().min(1),returned:z.number().int().nonnegative(),
      damaged:z.number().int().nonnegative(),missing:z.number().int().nonnegative()}).strict()).min(1).max(500)}).strict(),
]);
export const rentalCompletionResponseSchema=mobileSuccessEnvelopeSchema(z.object({
  outcome:z.enum(["completed","exception_recorded"]),
}).strict());
export type RentalCompletionRequest=z.infer<typeof rentalCompletionRequestSchema>;
