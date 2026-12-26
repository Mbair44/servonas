import {z} from "zod";
import {uuidSchema,isoDateSchema,isoDateTimeSchema} from "./common.ts";
import {bookingListStatuses,bookingPaymentStatuses,operationStatuses} from "./bookingList.ts";
const line=z.object({name:z.string(),quantity:z.number().int().positive()});
export const mobileRentalDetailSchema=z.object({
  id:uuidSchema,jobId:uuidSchema.nullable(),number:z.number().int(),status:z.enum(bookingListStatuses),timezone:z.string(),
  startsAt:isoDateTimeSchema.nullable(),endsAt:isoDateTimeSchema.nullable(),legacyDate:isoDateSchema.nullable(),
  customer:z.object({name:z.string(),phone:z.string().nullable(),email:z.string().nullable().optional()}),
  address:z.string().nullable(),notes:z.string().nullable().optional(),equipment:z.array(line),accessories:z.array(line),packages:z.array(z.string()),
  blowerRequirements:z.array(z.object({name:z.string(),quantity:z.number().int().positive().nullable(),horsepower:z.number().finite().positive().nullable()})).optional(),
  operations:z.array(z.object({type:z.enum(["delivery","pickup"]),status:z.enum(operationStatuses),scheduleConfirmed:z.boolean().optional(),startsAt:isoDateTimeSchema.nullable(),endsAt:isoDateTimeSchema.nullable(),employees:z.array(z.string()),
    assignedAction:z.object({operationId:uuidSchema,nextStatus:z.enum(["dispatched","en_route","arrived","in_progress","completed"])}).optional(),
    assignedOperationId:uuidSchema.optional(),
    checklist:z.array(z.object({key:z.string(),name:z.string(),quantity:z.number().int().positive(),verified:z.number().int().nonnegative().nullable(),damaged:z.number().int().nonnegative(),notes:z.string()})).optional()})),
  operationalPaymentState:z.enum(["no_payment_required","fully_paid","payment_required_before_delivery","office_attention_required"]).optional(),
  authorizationHistory:z.array(z.object({status:z.enum(["requested","authorized","revoked","expired"]),
   requestedAt:z.string(),authorizedAt:z.string().nullable(),chargeAt:z.string(),expiresAt:z.string(),
   amountCents:z.number().int().positive()})).max(20).optional(),
  authorizedCollection:z.object({amountCents:z.number().int().positive(),methods:z.array(z.enum(["cash","check"])).max(2)}).optional(),
  financial:z.object({totalCents:z.number().int().nonnegative().nullable(),paidCents:z.number().int().nonnegative().nullable(),balanceCents:z.number().int().nonnegative().nullable(),status:z.enum(bookingPaymentStatuses).nullable()}).optional(),
});
export type MobileRentalDetail=z.infer<typeof mobileRentalDetailSchema>;
export const mobileRentalDetailResponseSchema=z.object({data:mobileRentalDetailSchema.nullable(),requestId:z.string()});
export const rentalOperationTransitionRequestSchema=z.object({status:z.enum(["dispatched","en_route","arrived","in_progress","completed"]),requestId:uuidSchema}).strict();
export const rentalChecklistRequestSchema=z.object({key:z.string().min(1).max(300),quantity:z.number().int().nonnegative(),damaged:z.number().int().nonnegative(),notes:z.string().max(1000)}).strict();
import {rentalReturnContextSchema} from "./rentalReturn";
export const assignedRentalOperationResponseSchema=z.object({data:z.object({detail:mobileRentalDetailSchema,returnContext:rentalReturnContextSchema.nullable()})});
export const assignedRentalOperationListResponseSchema=z.object({data:z.object({timezone:z.string(),truncated:z.boolean(),items:z.array(z.object({
 id:uuidSchema,number:z.number().int(),type:z.enum(["delivery","pickup"]),status:z.string(),startsAt:isoDateTimeSchema.nullable(),customer:z.string()
}))})});
export const assignedRentalOperationSavedSchema=z.object({data:z.object({recorded:z.boolean()})});
