import {z} from "zod";
import {isoDateSchema,isoDateTimeSchema,uuidSchema} from "./common.ts";

export const bookingListStatuses=["pending_payment","paid","confirmed","completed","cancelled","expired","refunded"] as const;
export const operationStatuses=["scheduled","dispatched","en_route","arrived","in_progress","completed","canceled"] as const;
export const bookingPaymentStatuses=["unpaid","pending","partially_paid","paid","refunded"] as const;
export const bookingListFiltersSchema=z.object({
  range:z.enum(["upcoming","today","past","custom","all"]).default("upcoming"),
  from:isoDateSchema.optional(),to:isoDateSchema.optional(),q:z.string().trim().max(80).default(""),
  status:z.enum(bookingListStatuses).optional(),payment:z.enum(bookingPaymentStatuses).optional(),
  employee:uuidSchema.optional(),unassigned:z.boolean().optional(),
  operation:z.enum(["delivery","pickup"]).optional(),operationStatus:z.enum(operationStatuses).optional(),
  includeTest:z.boolean().optional(),includeInactive:z.boolean().optional(),custodyOnly:z.boolean().optional(),
  calendarWindow:z.boolean().optional(),
  cursor:z.string().max(1000).optional(),limit:z.coerce.number().int().min(1).max(50).default(25),
}).refine(v=>v.range!=="custom"||(!!v.from&&!!v.to&&v.from<=v.to),"Choose a valid date range.")
  .refine(v=>!v.custodyOnly||(v.range==="all"&&!v.q&&!v.status&&!v.payment&&!v.employee&&!v.unassigned&&!v.operation&&!v.operationStatus&&!v.calendarWindow),"Invalid custody view filters.")
  .refine(v=>!v.calendarWindow||(v.range==="custom"&&!!v.from&&!!v.to&&Date.parse(v.to)-Date.parse(v.from)<=31*86400000),"Invalid calendar window.");
export type BookingListFilters=z.infer<typeof bookingListFiltersSchema>;
export const bookingListItemSchema=z.object({
  id:uuidSchema,number:z.number(),jobId:uuidSchema.nullable(),jobNumber:z.number().nullable(),
  customer:z.string().nullable(),status:z.enum(bookingListStatuses),startsAt:isoDateTimeSchema,endsAt:isoDateTimeSchema.nullable(),
  product:z.string().nullable(),additionalProducts:z.number().int().nonnegative(),custodyException:z.boolean().optional(),
  payment:z.enum(bookingPaymentStatuses).optional(),
  operations:z.array(z.object({type:z.enum(["delivery","pickup"]),status:z.enum(operationStatuses),scheduleConfirmed:z.boolean().optional(),startsAt:isoDateTimeSchema.nullable(),endsAt:isoDateTimeSchema.nullable(),employees:z.array(z.string()),employeeIds:z.array(uuidSchema).optional()})),
});
export type BookingListItem=z.infer<typeof bookingListItemSchema>;
export const bookingListResponseSchema=z.object({data:z.object({timezone:z.string(),items:z.array(bookingListItemSchema),nextCursor:z.string().nullable(),financialAccess:z.boolean(),hasOutstandingCustody:z.boolean().optional()}),requestId:z.string()});
export type BookingListPage=z.infer<typeof bookingListResponseSchema>["data"];
