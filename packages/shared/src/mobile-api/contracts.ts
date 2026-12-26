import { z } from "zod";
import { mobileSuccessEnvelopeSchema, isoDateSchema, isoDateTimeSchema, requestIdSchema, uuidSchema } from "./common.ts";
import { workspaceSchema } from "./access.ts";

export const jobStatusSchema = z.enum([
  "draft", "pending", "confirmed", "scheduled", "dispatched", "en_route",
  "arrived", "in_progress", "completed", "canceled", "declined",
]);
export const jobPrioritySchema = z.enum(["low", "normal", "high", "urgent"]);
export const assignmentRoleSchema = z.enum(["primary", "helper"]);
export const technicianJobActionSchema = z.enum([
  "add_note",
  "upload_photo",
  "transition_status",
  "share_foreground_location",
]);

export const meResponseDataSchema = z.object({
  user: z.object({
    id: uuidSchema,
    email: z.string().email(),
    displayName: z.string().trim().min(1).max(200).nullable(),
  }).strict(),
  workspaces: z.array(workspaceSchema).max(100),
  serverTime: isoDateTimeSchema,
}).strict();
export const meResponseSchema = mobileSuccessEnvelopeSchema(meResponseDataSchema);

export const assignedJobSummarySchema = z.object({
  id: uuidSchema,
  businessId: uuidSchema,
  jobNumber: z.number().int().nonnegative(),
  title: z.string().trim().min(1).max(500),
  status: jobStatusSchema,
  priority: jobPrioritySchema,
  startsAt: isoDateTimeSchema.nullable(),
  arrivalWindowStart: isoDateTimeSchema.nullable(),
  arrivalWindowEnd: isoDateTimeSchema.nullable(),
  customerDisplayName: z.string().trim().min(1).max(300).nullable(),
  serviceName: z.string().trim().min(1).max(300).nullable(),
  serviceAddress: z.string().trim().min(1).max(1000).nullable(),
  assignmentRole: assignmentRoleSchema,
}).strict();

export const operationalDashboardSchema = z.object({
  asOfDate: isoDateSchema,
  timezone: z.string().trim().min(1).max(100),
  jobsToday: z.number().int().nonnegative(),
  inProgressJobs: z.number().int().nonnegative(),
  unassignedJobs: z.number().int().nonnegative(),
  pendingBookings: z.number().int().nonnegative(),
  techniciansWorking: z.number().int().nonnegative(),
  todayJobs: z.array(assignedJobSummarySchema.omit({ assignmentRole: true })).max(100),
}).strict();

export const financialDashboardSchema = z.object({
  paymentsTodayCents: z.number().int().nonnegative(),
  paymentsMonthCents: z.number().int().nonnegative(),
  outstandingInvoiceCents: z.number().int().nonnegative(),
  overdueInvoiceCents: z.number().int().nonnegative(),
  currency: z.string().regex(/^[A-Z]{3}$/),
}).strict();

export const ownerManagerDashboardDataSchema = z.object({
  workspace: workspaceSchema,
  generatedAt: isoDateTimeSchema,
  operational: operationalDashboardSchema,
  financial: financialDashboardSchema.nullable(),
}).strict().superRefine((response, ctx) => {
  if (response.workspace.membershipRole === "staff") {
    ctx.addIssue({ code: "custom", message: "Staff has no owner dashboard in Phase 1.", path: ["workspace", "membershipRole"] });
  }
  if (response.workspace.membershipRole === "manager" && response.financial !== null) {
    ctx.addIssue({ code: "custom", message: "Managers must not receive owner-only financial data.", path: ["financial"] });
  }
});
export const ownerManagerDashboardResponseSchema = mobileSuccessEnvelopeSchema(ownerManagerDashboardDataSchema);

export const technicianHomeDataSchema = z.object({
  workspace: workspaceSchema,
  generatedAt: isoDateTimeSchema,
  technician: z.object({
    id: uuidSchema,
    employeeId: uuidSchema,
    displayName: z.string().trim().min(1).max(200),
  }).strict(),
  currentJob: assignedJobSummarySchema.nullable(),
  todayJobs: z.array(assignedJobSummarySchema).max(100),
  upcomingJobs: z.array(assignedJobSummarySchema).max(100),
}).strict().superRefine((response, ctx) => {
  if (!response.workspace.technicianEligible) {
    ctx.addIssue({ code: "custom", message: "Technician home requires technician eligibility.", path: ["workspace", "technicianEligible"] });
  }
});
export const technicianHomeResponseSchema = mobileSuccessEnvelopeSchema(technicianHomeDataSchema);

export const mobileJobsRangeSchema = z.enum(["today", "upcoming", "past"]);
export const mobileJobsScopeSchema = z.enum(["all", "assigned"]);
export const mobileJobsQuerySchema = z.object({
  range: mobileJobsRangeSchema.default("today"),
  scope: mobileJobsScopeSchema.optional(),
  filter: z.enum(["unassigned","pending-bookings"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).strict();
export const mobileJobsListDataSchema = z.object({
  workspace: workspaceSchema,
  timezone: z.string().trim().min(1).max(100),
  range: mobileJobsRangeSchema,
  items: z.array(assignedJobSummarySchema).max(100),
  truncated: z.boolean(),
}).strict();
export const mobileJobsListResponseSchema = mobileSuccessEnvelopeSchema(mobileJobsListDataSchema);

/** Phase A intentionally creates reservations only; it never starts payment collection. */
export const mobileRentalBookingRequestSchema=z.object({
 idempotencyKey:uuidSchema,
 bundleId:uuidSchema.optional(),
 rentalDate:isoDateSchema,
 customer:z.object({existingCustomerId:uuidSchema.optional(),firstName:z.string().trim().min(1).max(100).optional(),lastName:z.string().trim().min(1).max(100).optional(),email:z.string().email().max(320).optional(),phone:z.string().trim().min(7).max(50).optional()}).strict(),
 delivery:z.object({address:z.string().trim().min(1).max(500),city:z.string().trim().min(1).max(160),zip:z.string().trim().min(3).max(20)}).strict(),
 items:z.array(z.object({inventoryItemId:uuidSchema,quantity:z.number().int().min(1).max(100)}).strict()).min(1).max(50),
 setupProductIds:z.array(uuidSchema).max(50).optional(),
 technicianIds:z.array(uuidSchema).max(20).refine(ids=>new Set(ids).size===ids.length,"Duplicate technician IDs are not allowed.").optional(),
 schedule:z.object({eventDate:isoDateSchema,eventStartTime:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),pickupDate:isoDateSchema,pickupTime:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)}).strict().optional(),
 addons:z.array(z.object({addonId:uuidSchema,quantity:z.number().int().min(1).max(100)}).strict()).max(100).optional(),promoCode:z.string().trim().min(1).max(100).optional(),reviewedQuoteFingerprint:z.string().regex(/^[a-f0-9]{64}$/).optional(),verifiedDelivery:z.object({placeId:z.string().trim().min(1).max(300).optional(),address:z.object({line1:z.string().trim().min(1).max(300),city:z.string().trim().min(1).max(150),state:z.string().trim().min(1).max(100),postalCode:z.string().trim().min(1).max(30),country:z.string().trim().min(2).max(3)}).strict().optional()}).strict().optional(),
}).strict().superRefine((value,ctx)=>{if(!value.customer.existingCustomerId&&(!value.customer.firstName||!value.customer.lastName||!value.customer.phone))ctx.addIssue({code:"custom",message:"Choose a customer or provide their name and phone.",path:["customer"]});});
export const mobileRentalBookingDataSchema=z.object({bookingId:uuidSchema,bookingNumber:z.number().int().nonnegative(),jobId:uuidSchema,timezone:z.string().trim().min(1).max(100),status:z.string().trim().min(1).max(100),totalCents:z.number().int().nonnegative(),duplicate:z.boolean(),assignmentPending:z.boolean().optional()}).strict();
export const mobileRentalBookingResponseSchema=mobileSuccessEnvelopeSchema(mobileRentalBookingDataSchema);
const serviceJobMoneyCentsSchema=z.number().int().min(0).max(2147483647);
export const mobileServiceJobCreateRequestSchema=z.object({idempotencyKey:uuidSchema,customerId:uuidSchema,serviceLocationId:uuidSchema.nullable().optional(),serviceId:uuidSchema.nullable().optional(),technicianIds:z.array(uuidSchema).max(20).default([]),title:z.string().trim().min(1).max(500),description:z.string().max(10_000).nullable().optional(),internalNotes:z.string().max(10_000).nullable().optional(),customerNotes:z.string().max(10_000).nullable().optional(),startsAt:z.string().datetime().nullable().optional(),endsAt:z.string().datetime().nullable().optional(),arrivalWindowStart:z.string().datetime().nullable().optional(),arrivalWindowEnd:z.string().datetime().nullable().optional(),estimatedDurationMinutes:z.number().int().positive().max(10080).nullable().optional(),serviceAddress:z.string().max(1000).nullable().optional(),subtotalCents:serviceJobMoneyCentsSchema,taxCents:serviceJobMoneyCentsSchema.default(0),discountCents:serviceJobMoneyCentsSchema.default(0),status:jobStatusSchema.default("pending"),priority:jobPrioritySchema.default("normal"),paymentStatus:z.enum(["unpaid","pending","partially_paid","paid","refunded","void"]).default("unpaid")}).strict();
export const mobileServiceJobCreateDataSchema=z.object({jobId:uuidSchema,duplicate:z.boolean(),assignmentPending:z.boolean(),totalCents:z.number().int()}).strict();
export const mobileServiceJobCreateResponseSchema=mobileSuccessEnvelopeSchema(mobileServiceJobCreateDataSchema);
/** Read-only helper for native forms. Staff-entered amounts stay authoritative. */
export const mobileServiceJobPreviewRequestSchema=mobileServiceJobCreateRequestSchema.omit({idempotencyKey:true,customerId:true,title:true}).extend({serviceId:uuidSchema.nullable().optional()}).strict();
export const mobileServiceJobPreviewDataSchema=z.object({subtotalCents:serviceJobMoneyCentsSchema,taxCents:serviceJobMoneyCentsSchema,discountCents:serviceJobMoneyCentsSchema,totalCents:z.number().int(),catalogSuggestion:z.object({serviceId:uuidSchema,subtotalCents:serviceJobMoneyCentsSchema}).strict().nullable()}).strict();
export const mobileServiceJobPreviewResponseSchema=mobileSuccessEnvelopeSchema(mobileServiceJobPreviewDataSchema);
const bookingConfigNumberSchema=z.number().finite();
const bookingConfigJsonArraySchema=z.array(z.unknown());
export const mobileBookingConfigDataSchema=z.object({
 bookingTypes:z.object({rental:z.boolean(),service:z.boolean()}).strict(),
 timezone:z.string().trim().min(1).max(100),
 delivery:z.object({enabled:z.boolean(),pricing_method:z.string(),free_radius_miles:bookingConfigNumberSchema,per_mile_rate_cents:z.number().int(),minimum_fee_cents:z.number().int(),maximum_distance_miles:bookingConfigNumberSchema.nullable(),outside_area_action:z.string(),long_distance_fee_cents:z.number().int(),delivery_taxable:z.boolean(),tiers:bookingConfigJsonArraySchema}).strict().nullable(),
 customFields:bookingConfigJsonArraySchema,
 tax:z.object({businessRate:bookingConfigNumberSchema,rates:z.array(z.object({id:uuidSchema,name:z.string(),rate_basis_points:z.number().int(),is_default:z.boolean(),jurisdiction_notes:z.string().nullable()}).strict()),billing:z.object({tax_enabled:z.boolean(),default_tax_rate_basis_points:z.number().int(),tax_calculation_method:z.string(),tax_display_mode:z.string(),default_invoice_item_taxable:z.boolean()}).strict().nullable()}).strict(),
 discounts:z.array(z.object({id:uuidSchema,name:z.string(),code:z.string(),discount_type:z.string(),discount_value:z.number().int(),applies_to:z.string(),application_method:z.string(),minimum_subtotal_cents:z.number().int().nullable(),starts_at:isoDateTimeSchema.nullable(),expires_at:isoDateTimeSchema.nullable(),usage_limit:z.number().int().nullable(),per_customer_limit:z.number().int().nullable(),first_time_customer_only:z.boolean(),tiers:bookingConfigJsonArraySchema}).strict()),
 deposit:z.object({rentalDepositPercent:bookingConfigNumberSchema}).strict().nullable(),
 bookingStatuses:z.array(z.enum(["pending_payment","paid","confirmed","cancelled","expired","refunded"])),
 scheduling:z.object({minimumNoticeHours:z.number().int(),maximumDaysAhead:z.number().int(),bufferMinutes:z.number().int(),autoConfirm:z.boolean(),collectAddress:z.boolean(),dailyAppointmentLimit:z.number().int().nullable(),rentalDurationMinutes:z.number().int(),standardRentalHours:z.number().int(),allowMultiDayRentals:z.boolean(),additionalDayPricingType:z.string(),additionalDayDiscountPercent:bookingConfigNumberSchema,additionalDayFlatRateCents:z.number().int().nullable(),maxRentalDays:z.number().int().nullable(),allowExtendedRental:z.boolean(),additionalHourPriceCents:z.number().int(),overnightAvailable:z.boolean(),overnightPriceCents:z.number().int(),allowSameDayMultipleBookings:z.boolean(),enforceMinimumNoticeForStaffJobUpdates:z.boolean(),availability:z.array(z.object({weekday:z.number().int(),start_time:z.string(),end_time:z.string()}).strict()),blackouts:z.array(z.object({starts_at:isoDateTimeSchema,ends_at:isoDateTimeSchema,reason:z.string().nullable()}).strict())}).strict().nullable(),
 manualBookingEntitlement:z.object({planKey:z.string(),rolloutEnabled:z.boolean()}).strict().nullable(),
}).strict();
export const mobileBookingConfigResponseSchema=mobileSuccessEnvelopeSchema(mobileBookingConfigDataSchema);
export const mobileAssignableEmployeeSchema=z.object({id:uuidSchema,employeeId:uuidSchema,displayName:z.string().trim().min(1).max(200),roles:z.array(z.string().trim().min(1).max(100)),profileImageUrl:z.string().nullable()}).strict();
export const mobileAssignableEmployeesDataSchema=z.object({employees:z.array(mobileAssignableEmployeeSchema)}).strict();
export const mobileAssignableEmployeesResponseSchema=mobileSuccessEnvelopeSchema(mobileAssignableEmployeesDataSchema);
export const mobileCustomerSearchQuerySchema=z.object({q:z.string().trim().max(160).default(""),limit:z.coerce.number().int().min(1).max(50).default(25),offset:z.coerce.number().int().min(0).default(0)}).strict();
export const mobileCustomerSchema=z.object({id:uuidSchema,displayName:z.string().min(1).max(300),companyName:z.string().nullable(),email:z.string().nullable(),phone:z.string().nullable()}).strict();
export const mobileCustomerSearchDataSchema=z.object({workspace:workspaceSchema,items:z.array(mobileCustomerSchema),total:z.number().int().nonnegative(),nextOffset:z.number().int().nonnegative().nullable()}).strict();export const mobileCustomerSearchResponseSchema=mobileSuccessEnvelopeSchema(mobileCustomerSearchDataSchema);
export const mobileCustomerCreateRequestSchema=z.object({firstName:z.string().trim().min(1).max(100),lastName:z.string().trim().max(100).optional(),companyName:z.string().trim().max(200).optional(),email:z.string().email().max(320).optional(),phone:z.string().trim().min(7).max(50),confirmDuplicate:z.boolean().default(false)}).strict();
export const mobileCustomerCreateDataSchema=z.object({workspace:workspaceSchema,customer:z.object({id:uuidSchema,first_name:z.string(),last_name:z.string().nullable(),company_name:z.string().nullable(),email:z.string().nullable(),phone:z.string().nullable()}).nullable(),duplicate:z.object({id:uuidSchema,displayName:z.string(),email:z.string().nullable(),phone:z.string().nullable()}).nullable()}).strict();export const mobileCustomerCreateResponseSchema=mobileSuccessEnvelopeSchema(mobileCustomerCreateDataSchema);
export const mobileCatalogRentalSchema=z.object({id:uuidSchema,name:z.string().trim().min(1).max(300),category:z.string().nullable(),priceCents:z.number().int().nonnegative(),stockQuantity:z.number().int().nonnegative(),allowQuantity:z.boolean(),imageUrl:z.string().nullable(),setup:z.object({eligible:z.boolean(),unitRateCents:z.number().int().nonnegative(),pricingSource:z.enum(["category","product_override"]),complimentary:z.boolean(),minimumChargeCents:z.number().int().nonnegative()}).strict()}).strict();
export const mobileCatalogServiceSchema=z.object({id:uuidSchema,name:z.string().trim().min(1).max(300),category:z.string().nullable(),priceCents:z.number().int().nonnegative()}).strict();
export const mobileCatalogAddonSchema=z.object({id:uuidSchema,name:z.string().trim().min(1).max(300),description:z.string().nullable(),priceCents:z.number().int().nonnegative(),maxQuantity:z.number().int().positive(),imageUrl:z.string().nullable()}).strict();
export const mobileCatalogPackageSchema=z.object({id:uuidSchema,name:z.string().trim().min(1).max(300),description:z.string().nullable(),weekdayPriceCents:z.number().int().nonnegative(),weekendPriceCents:z.number().int().nonnegative(),items:z.array(z.object({inventoryItemId:uuidSchema,quantity:z.number().int().positive()}).strict()).min(1).max(50)}).strict();
export const mobileCatalogDataSchema=z.object({workspace:workspaceSchema,rentals:z.array(mobileCatalogRentalSchema).max(1000),packages:z.array(mobileCatalogPackageSchema).max(100).default([]),services:z.array(mobileCatalogServiceSchema).max(1000),addons:z.array(mobileCatalogAddonSchema).max(1000)}).strict();export const mobileCatalogResponseSchema=mobileSuccessEnvelopeSchema(mobileCatalogDataSchema);
export const mobileCustomerAddressSchema=z.object({id:uuidSchema,location_name:z.string().nullable(),street_address:z.string(),unit:z.string().nullable(),city:z.string().nullable(),state:z.string().nullable(),postal_code:z.string().nullable(),is_primary:z.boolean()}).strict();export const mobileCustomerAddressesDataSchema=z.object({workspace:workspaceSchema,items:z.array(mobileCustomerAddressSchema).max(100)}).strict();export const mobileCustomerAddressesResponseSchema=mobileSuccessEnvelopeSchema(mobileCustomerAddressesDataSchema);

/** Read-only employee time-clock state. Compensation and payroll data are intentionally excluded. */
export const mobileTimekeepingDataSchema = z.object({
  capturePunchLocation: z.boolean().optional(),
  enabled: z.boolean(),
  eligible: z.boolean(),
  timeZone: z.string().trim().min(1).max(100).nullable(),
  currentShift: z.object({ id: uuidSchema, startedAt: isoDateTimeSchema }).strict().nullable(),
  activeBreak: z.object({ startedAt: isoDateTimeSchema }).strict().nullable(),
  todayPayableSeconds: z.number().int().nonnegative(),
  workweek: z.object({
    regularSeconds: z.number().int().nonnegative(),
    overtimeSeconds: z.number().int().nonnegative(),
  }).strict(),
  recentShifts: z.array(z.object({
    id: uuidSchema,
    startedAt: isoDateTimeSchema,
    endedAt: isoDateTimeSchema,
    status: z.string().trim().min(1).max(50),
  }).strict()).max(20),
}).strict();
export const mobileTimekeepingResponseSchema = mobileSuccessEnvelopeSchema(mobileTimekeepingDataSchema);
/** Employee-only historical timecard data. Compensation and employer review data are intentionally excluded. */
export const mobileTimecardPeriodSchema=z.object({id:uuidSchema,startsOn:z.string().date(),endsOn:z.string().date(),scheduledPayday:z.string().date().nullable()}).strict();
export const mobileTimecardShiftSchema=z.object({id:uuidSchema,clockInAt:isoDateTimeSchema,clockOutAt:isoDateTimeSchema.nullable(),status:z.string().trim().min(1).max(50),breaks:z.array(z.object({startedAt:isoDateTimeSchema,endedAt:isoDateTimeSchema.nullable(),paid:z.boolean(),status:z.string().trim().min(1).max(50)}).strict()).max(100)}).strict();
export const mobileEmployeeTimecardDataSchema=z.object({enabled:z.boolean(),eligible:z.boolean(),timeZone:z.string().trim().min(1).max(100).nullable(),availablePeriods:z.array(mobileTimecardPeriodSchema).max(100),selectedPeriod:mobileTimecardPeriodSchema.nullable(),regularSeconds:z.number().int().nonnegative(),overtimeSeconds:z.number().int().nonnegative(),totalPayableSeconds:z.number().int().nonnegative(),paidBreakSeconds:z.number().int().nonnegative(),unpaidBreakSeconds:z.number().int().nonnegative(),shifts:z.array(mobileTimecardShiftSchema).max(250),warnings:z.array(z.string().trim().min(1).max(200)).max(50)}).strict();
export const mobileEmployeeTimecardResponseSchema=mobileSuccessEnvelopeSchema(mobileEmployeeTimecardDataSchema);
export const mobileClockInDataSchema = z.object({ shiftId: uuidSchema, clockedIn: z.literal(true) }).strict();
export const mobileClockOutDataSchema = z.object({ shiftId: uuidSchema, clockedIn: z.literal(false) }).strict();
export const mobileStartBreakDataSchema = z.object({ breakId: uuidSchema, active: z.literal(true), paid: z.boolean() }).strict();
export const mobileEndBreakDataSchema = z.object({ breakId: uuidSchema, active: z.literal(false) }).strict();
export const mobileClockInResponseSchema = mobileSuccessEnvelopeSchema(mobileClockInDataSchema);
export const mobileClockOutResponseSchema = mobileSuccessEnvelopeSchema(mobileClockOutDataSchema);
export const mobileStartBreakResponseSchema = mobileSuccessEnvelopeSchema(mobileStartBreakDataSchema);
export const mobileEndBreakResponseSchema = mobileSuccessEnvelopeSchema(mobileEndBreakDataSchema);

const operationalEquipmentSchema=z.object({name:z.string(),quantity:z.number().int().positive()}).strict();
const mobileRentalManifestSchema=z.discriminatedUnion("status",[
 z.object({status:z.literal("unavailable")}).strict(),
 z.object({status:z.literal("ready"),
  rentals:z.array(operationalEquipmentSchema.extend({resources:z.array(operationalEquipmentSchema)}).strict()),
  collection:z.array(operationalEquipmentSchema),
  electrical:z.object({
   requirements:z.array(operationalEquipmentSchema.extend({
    state:z.enum(["unknown","nonpowered","powered"]),outlets:z.number().int().positive().nullable(),
    deviceCount:z.number().int().positive().nullable(),loadSpecified:z.boolean(),instructions:z.string().nullable()
   }).strict()),
   powerAnswer:z.enum(["available","unsure","generator","unreported"]),
   generatorStatus:z.enum(["approved","unverified","not_requested"]),
   generators:z.array(operationalEquipmentSchema),officeReview:z.boolean()
  }).strict().nullable()
 }).strict()
]);

export const jobDetailDataSchema = z.object({
  rentalManifest: mobileRentalManifestSchema.nullable().optional(),
  rentalSetup: z.object({required:z.boolean(),name:z.string(),description:z.string().nullable(),equipment:z.array(z.object({inventoryItemId:uuidSchema,name:z.string(),quantity:z.number().int().positive()}).strict())}).strict().nullable().optional(),
  electrical: z.array(z.string()).optional(),
  electricalPickup: z.array(z.string()).optional(),
  workspace: workspaceSchema,
  job: z.object({
    id: uuidSchema,
    businessId: uuidSchema,
    jobNumber: z.number().int().nonnegative(),
    title: z.string().trim().min(1).max(500),
    description: z.string().max(10_000).nullable(),
    status: jobStatusSchema,
    priority: jobPrioritySchema,
    startsAt: isoDateTimeSchema.nullable(),
    endsAt: isoDateTimeSchema.nullable(),
    arrivalWindowStart: isoDateTimeSchema.nullable(),
    arrivalWindowEnd: isoDateTimeSchema.nullable(),
    customer: z.object({
      id: uuidSchema,
      displayName: z.string().trim().min(1).max(300),
      phone: z.string().trim().min(1).max(50).nullable(),
    }).strict().nullable(),
    service: z.object({ id: uuidSchema, name: z.string().trim().min(1).max(300) }).strict().nullable(),
    serviceAddress: z.string().trim().min(1).max(1000).nullable(),
  }).strict(),
  assignment: z.object({
    role: assignmentRoleSchema.nullable(),
    allowedActions: z.array(technicianJobActionSchema).max(10),
  }).strict(),
  payment: z.object({
    state: z.enum(["no_payment_required","fully_paid","outstanding_balance","payment_required_before_delivery","office_attention_required","financial_state_unavailable"]),
    collectionAuthorized: z.boolean(),
    authorizedAmountCents: z.number().int().nonnegative(),
    permittedMethods: z.array(z.enum(["cash","check"])).max(2),
    partialPaymentsAllowed: z.boolean(),
    minimumPartialPaymentCents: z.number().int().nonnegative(),
  }).strict(),
  // Projected by the server for office users; this is UX information only.
  completionChargeAvailable: z.boolean().optional(),
  permittedStatusTransitions: z.array(jobStatusSchema).max(20),
  notes: z.array(z.object({
    id: uuidSchema,
    body: z.string().trim().min(1).max(4000),
    authorName: z.string().trim().min(1).max(200),
    createdAt: isoDateTimeSchema,
  }).strict()).max(100),
}).strict().superRefine((response, ctx) => {
  const actions = new Set(response.assignment.allowedActions);
  if (actions.size !== response.assignment.allowedActions.length) {
    ctx.addIssue({ code: "custom", message: "Allowed actions must not contain duplicates.", path: ["assignment", "allowedActions"] });
  }
  if (response.assignment.role === "helper" && actions.has("transition_status")) {
    ctx.addIssue({ code: "custom", message: "Only the primary technician may transition a shared job.", path: ["assignment", "allowedActions"] });
  }
});
export const jobDetailResponseSchema = mobileSuccessEnvelopeSchema(jobDetailDataSchema);

export const transitionJobStatusRequestSchema = z.object({
  // Office users follow the same status graph as the web workflow. The API
  // determines whether the caller may perform a requested transition.
  status: jobStatusSchema,
  idempotencyKey: uuidSchema,
  expectedCurrentStatus: jobStatusSchema.optional(),
  collectPayment: z.boolean().optional(),
}).strict();
export const transitionJobStatusDataSchema = z.object({
  jobId: uuidSchema,
  status: jobStatusSchema,
  changed: z.boolean(),
  completionMessage: z.string().trim().min(1).max(500),
  billingRequiresAttention: z.boolean(),
}).strict();
export const transitionJobStatusResponseSchema = mobileSuccessEnvelopeSchema(transitionJobStatusDataSchema);

export const addJobNoteRequestSchema = z.object({
  body: z.string().trim().min(1).max(4000),
  idempotencyKey: uuidSchema,
}).strict();
export const addJobNoteDataSchema = z.object({jobId: uuidSchema,noteId: uuidSchema}).strict();
export const addJobNoteResponseSchema = mobileSuccessEnvelopeSchema(addJobNoteDataSchema);

export const mobileCursorSchema=z.string().min(1).max(512);
export const mobileConversationKeySchema=z.string().regex(/^(customer:[0-9a-fA-F-]{36}|phone:\+[1-9]\d{7,14})$/);
export const mobileMessageDirectionSchema=z.enum(["inbound","outbound"]);
export const mobileAttachmentSchema=z.object({id:uuidSchema,contentType:z.string().trim().min(1).max(100),fileSizeBytes:z.number().int().nonnegative().nullable(),processingStatus:z.enum(["queued","processing","ready","failed","uploaded"])}).strict();
export const mobileConversationSummarySchema=z.object({key:mobileConversationKeySchema,displayName:z.string().trim().min(1).max(300),phoneNumber:z.string().regex(/^\+[1-9]\d{7,14}$/),latestPreview:z.string().max(1600),latestAt:isoDateTimeSchema,unreadCount:z.number().int().nonnegative(),latestDirection:mobileMessageDirectionSchema}).strict();
export const mobileConversationListQuerySchema=z.object({cursor:mobileCursorSchema.optional(),limit:z.coerce.number().int().min(1).max(50).default(25)}).strict();
export const mobileConversationListDataSchema=z.object({workspace:workspaceSchema,items:z.array(mobileConversationSummarySchema).max(50),nextCursor:mobileCursorSchema.nullable()}).strict();
export const mobileConversationListResponseSchema=mobileSuccessEnvelopeSchema(mobileConversationListDataSchema);
export const mobileConversationMessageSchema=z.object({id:uuidSchema,direction:mobileMessageDirectionSchema,body:z.string().max(1600),status:z.string().trim().min(1).max(100),occurredAt:isoDateTimeSchema,attachments:z.array(mobileAttachmentSchema).max(10)}).strict();
export const mobileConversationMessagesDataSchema=z.object({workspace:workspaceSchema,key:mobileConversationKeySchema,items:z.array(mobileConversationMessageSchema).max(100),nextCursor:mobileCursorSchema.nullable()}).strict();
export const mobileConversationMessagesResponseSchema=mobileSuccessEnvelopeSchema(mobileConversationMessagesDataSchema);
export const sendConversationMessageRequestSchema=z.object({body:z.string().trim().max(1600),idempotencyKey:uuidSchema,attachmentIds:z.array(uuidSchema).max(10).default([])}).strict().superRefine((value,ctx)=>{if(!value.body&&value.attachmentIds.length===0)ctx.addIssue({code:"custom",message:"Message text or an attachment is required."});});
export const sendConversationMessageDataSchema=z.object({messageId:uuidSchema,status:z.string().trim().min(1).max(100),submitted:z.boolean(),uncertain:z.boolean()}).strict();
export const sendConversationMessageResponseSchema=mobileSuccessEnvelopeSchema(sendConversationMessageDataSchema);
export const prepareConversationAttachmentRequestSchema=z.object({name:z.string().trim().min(1).max(255),contentType:z.enum(["image/jpeg","image/png","image/gif","video/mp4","video/3gpp"]),fileSizeBytes:z.number().int().positive().max(5*1024*1024),ordinal:z.number().int().min(0).max(9)}).strict();
export const prepareConversationAttachmentDataSchema=z.object({attachmentId:uuidSchema,bucket:z.literal("customer-message-media"),path:z.string().min(1).max(500),uploadToken:z.string().min(1).max(4000)}).strict();
export const prepareConversationAttachmentResponseSchema=mobileSuccessEnvelopeSchema(prepareConversationAttachmentDataSchema);
export const markConversationReadDataSchema=z.object({markedCount:z.number().int().min(0).max(1000)}).strict();
export const markConversationReadResponseSchema=mobileSuccessEnvelopeSchema(markConversationReadDataSchema);

export const foregroundLocationRequestSchema = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  accuracyMeters: z.number().finite().min(0).max(5000),
  capturedAt: isoDateTimeSchema,
  headingDegrees: z.number().finite().min(0).max(360).nullable().optional(),
  speedMetersPerSecond: z.number().finite().min(0).max(200).nullable().optional(),
  startTravel: z.boolean().default(false),
  foregroundConsent: z.literal(true),
  idempotencyKey: requestIdSchema,
}).strict();

const mobileRentalPreviewLineSchema=z.object({inventoryItemId:uuidSchema,quantity:z.number().int().min(1).max(1000)}).strict();
const mobileRentalPreviewScheduleSchema=z.object({eventDate:isoDateSchema,eventStartTime:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),pickupDate:isoDateSchema,pickupTime:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),deliveryDate:isoDateSchema.optional(),deliveryTime:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional()}).strict();
export const mobileRentalAvailabilityPreviewRequestSchema=z.object({items:z.array(mobileRentalPreviewLineSchema).min(1).max(100),bundleId:uuidSchema.optional(),schedule:mobileRentalPreviewScheduleSchema}).strict();
export const mobileRentalAvailabilityPreviewDataSchema=z.object({workspace:workspaceSchema,timezone:z.string().trim().min(1).max(100),available:z.boolean(),conflicts:z.array(z.object({code:z.enum(["INVENTORY_UNAVAILABLE","SCHEDULING_RESTRICTED","BLACKOUT","INVALID_WINDOW"]),inventoryItemId:uuidSchema.nullable(),message:z.string().trim().min(1).max(500)}).strict()).max(100),availability:z.array(z.object({inventoryItemId:uuidSchema,requestedQuantity:z.number().int().positive(),availableQuantity:z.number().int().nonnegative()}).strict()).max(100)}).strict();
export const mobileRentalAvailabilityPreviewResponseSchema=mobileSuccessEnvelopeSchema(mobileRentalAvailabilityPreviewDataSchema);
const mobileSetupSelectionSchema=z.object({inventoryItemId:uuidSchema,category:z.string(),quantity:z.number().int().positive(),unitRateCents:z.number().int().nonnegative(),overrideMode:z.enum(["inherited","custom","complimentary"])}).strict();
const mobileSetupQuoteSchema=z.object({selected:z.boolean(),eligible:z.boolean(),rawServiceSubtotalCents:z.number().int().nonnegative(),minimumChargeAdjustmentCents:z.number().int().nonnegative(),feeCents:z.number().int().nonnegative(),selectedProducts:z.array(mobileSetupSelectionSchema).max(100)}).strict().default({selected:false,eligible:false,rawServiceSubtotalCents:0,minimumChargeAdjustmentCents:0,feeCents:0,selectedProducts:[]});
export const mobileRentalQuotePreviewRequestSchema=z.object({items:z.array(mobileRentalPreviewLineSchema).min(1).max(100),bundleId:uuidSchema.optional(),setupProductIds:z.array(uuidSchema).max(100).default([]),addons:z.array(z.object({addonId:uuidSchema,quantity:z.number().int().min(1).max(100)}).strict()).max(100).default([]),schedule:mobileRentalPreviewScheduleSchema,promoCode:z.string().trim().min(1).max(100).optional(),customerId:uuidSchema.optional(),delivery:z.object({placeId:z.string().trim().min(1).max(300).optional(),address:z.object({line1:z.string().trim().min(1).max(300),city:z.string().trim().min(1).max(150),state:z.string().trim().min(1).max(100),postalCode:z.string().trim().min(1).max(30),country:z.string().trim().min(2).max(3)}).strict().optional()}).strict().optional(),authorizedUnitPriceOverrides:z.array(z.object({inventoryItemId:uuidSchema,unitPriceCents:z.number().int().nonnegative()}).strict()).max(100).optional()}).strict();
export const mobileRentalQuotePreviewDataSchema=z.object({workspace:workspaceSchema,quoteFingerprint:z.string().regex(/^[a-f0-9]{64}$/),timezone:z.string().trim().min(1).max(100),availability:mobileRentalAvailabilityPreviewDataSchema.pick({available:true,conflicts:true,availability:true}),lines:z.array(z.object({inventoryItemId:uuidSchema,name:z.string().trim().min(1).max(300),quantity:z.number().int().positive(),unitPriceCents:z.number().int().nonnegative(),amountCents:z.number().int().nonnegative()}).strict()).max(100),addons:z.array(z.object({addonId:uuidSchema,name:z.string().trim().min(1).max(300),quantity:z.number().int().positive(),unitPriceCents:z.number().int().nonnegative(),amountCents:z.number().int().nonnegative()}).strict()).max(100),setupService:mobileSetupQuoteSchema,subtotalCents:z.number().int().nonnegative(),discountCents:z.number().int().nonnegative(),deliveryFeeCents:z.number().int().nonnegative(),taxCents:z.number().int().nonnegative(),totalCents:z.number().int().nonnegative(),depositCents:z.number().int().nonnegative(),balanceDueCents:z.number().int().nonnegative(),taxDisplayMode:z.enum(["exclusive","inclusive"]),delivery:z.object({eligible:z.boolean(),requiresQuote:z.boolean(),distanceMiles:z.number().nonnegative(),driveMinutes:z.number().nonnegative().nullable()}).strict().nullable()}).strict();
export const mobileRentalQuotePreviewResponseSchema=mobileSuccessEnvelopeSchema(mobileRentalQuotePreviewDataSchema);

export type JobStatus = z.infer<typeof jobStatusSchema>;
export type JobPriority = z.infer<typeof jobPrioritySchema>;
export type AssignmentRole = z.infer<typeof assignmentRoleSchema>;
export type TechnicianJobAction = z.infer<typeof technicianJobActionSchema>;
export type MeResponseData = z.infer<typeof meResponseDataSchema>;
export type MeResponse = z.infer<typeof meResponseSchema>;
export type AssignedJobSummary = z.infer<typeof assignedJobSummarySchema>;
export type OwnerManagerDashboardData = z.infer<typeof ownerManagerDashboardDataSchema>;
export type OwnerManagerDashboardResponse = z.infer<typeof ownerManagerDashboardResponseSchema>;
export type TechnicianHomeData = z.infer<typeof technicianHomeDataSchema>;
export type TechnicianHomeResponse = z.infer<typeof technicianHomeResponseSchema>;
export type MobileJobsRange = z.infer<typeof mobileJobsRangeSchema>;
export type MobileJobsListData = z.infer<typeof mobileJobsListDataSchema>;
export type MobileRentalBookingRequest=z.infer<typeof mobileRentalBookingRequestSchema>;
export type MobileRentalBookingData=z.infer<typeof mobileRentalBookingDataSchema>;
export type MobileRentalBookingResponse=z.infer<typeof mobileRentalBookingResponseSchema>;
export type MobileServiceJobCreateRequest=z.infer<typeof mobileServiceJobCreateRequestSchema>;
export type MobileServiceJobCreateData=z.infer<typeof mobileServiceJobCreateDataSchema>;export type MobileServiceJobPreviewRequest=z.infer<typeof mobileServiceJobPreviewRequestSchema>;export type MobileServiceJobPreviewData=z.infer<typeof mobileServiceJobPreviewDataSchema>;
export type MobileBookingConfigData=z.infer<typeof mobileBookingConfigDataSchema>;export type MobileBookingConfigResponse=z.infer<typeof mobileBookingConfigResponseSchema>;
export type MobileAssignableEmployee=z.infer<typeof mobileAssignableEmployeeSchema>;export type MobileAssignableEmployeesData=z.infer<typeof mobileAssignableEmployeesDataSchema>;export type MobileAssignableEmployeesResponse=z.infer<typeof mobileAssignableEmployeesResponseSchema>;
export type MobileCustomerSearchData=z.infer<typeof mobileCustomerSearchDataSchema>;export type MobileCustomerCreateRequest=z.infer<typeof mobileCustomerCreateRequestSchema>;
export type MobileCustomer=z.infer<typeof mobileCustomerSchema>;export type MobileCustomerAddress=z.infer<typeof mobileCustomerAddressSchema>;
export type MobileCatalogRental=z.infer<typeof mobileCatalogRentalSchema>;export type MobileCatalogService=z.infer<typeof mobileCatalogServiceSchema>;export type MobileCatalogData=z.infer<typeof mobileCatalogDataSchema>;
export type MobileCatalogAddon=z.infer<typeof mobileCatalogAddonSchema>;
export type MobileCustomerAddressesData=z.infer<typeof mobileCustomerAddressesDataSchema>;
export type MobileRentalAvailabilityPreviewRequest=z.infer<typeof mobileRentalAvailabilityPreviewRequestSchema>;export type MobileRentalAvailabilityPreviewData=z.infer<typeof mobileRentalAvailabilityPreviewDataSchema>;export type MobileRentalAvailabilityPreviewResponse=z.infer<typeof mobileRentalAvailabilityPreviewResponseSchema>;
export type MobileRentalQuotePreviewRequest=z.infer<typeof mobileRentalQuotePreviewRequestSchema>;export type MobileRentalQuotePreviewData=z.infer<typeof mobileRentalQuotePreviewDataSchema>;export type MobileRentalQuotePreviewResponse=z.infer<typeof mobileRentalQuotePreviewResponseSchema>;
export type MobileTimekeepingData = z.infer<typeof mobileTimekeepingDataSchema>;
export type MobileTimekeepingResponse = z.infer<typeof mobileTimekeepingResponseSchema>;
export type MobileEmployeeTimecardData=z.infer<typeof mobileEmployeeTimecardDataSchema>;
export type MobileEmployeeTimecardResponse=z.infer<typeof mobileEmployeeTimecardResponseSchema>;
export type MobileClockInData = z.infer<typeof mobileClockInDataSchema>;
export type MobileClockOutData = z.infer<typeof mobileClockOutDataSchema>;
export type MobileStartBreakData = z.infer<typeof mobileStartBreakDataSchema>;
export type MobileEndBreakData = z.infer<typeof mobileEndBreakDataSchema>;
export type JobDetailData = z.infer<typeof jobDetailDataSchema>;
export type JobDetailResponse = z.infer<typeof jobDetailResponseSchema>;
export type TransitionJobStatusRequest = z.infer<typeof transitionJobStatusRequestSchema>;
export type TransitionJobStatusData = z.infer<typeof transitionJobStatusDataSchema>;
export type TransitionJobStatusResponse = z.infer<typeof transitionJobStatusResponseSchema>;
export type AddJobNoteRequest = z.infer<typeof addJobNoteRequestSchema>;
export type AddJobNoteData = z.infer<typeof addJobNoteDataSchema>;
export type AddJobNoteResponse = z.infer<typeof addJobNoteResponseSchema>;
export type MobileConversationSummary=z.infer<typeof mobileConversationSummarySchema>;
export type MobileConversationListData=z.infer<typeof mobileConversationListDataSchema>;
export type MobileConversationMessage=z.infer<typeof mobileConversationMessageSchema>;
export type MobileConversationMessagesData=z.infer<typeof mobileConversationMessagesDataSchema>;
export type SendConversationMessageRequest=z.infer<typeof sendConversationMessageRequestSchema>;
export type PrepareConversationAttachmentRequest=z.infer<typeof prepareConversationAttachmentRequestSchema>;
export type ForegroundLocationRequest = z.infer<typeof foregroundLocationRequestSchema>;

/** Minimal operational booking projection for the mobile dashboard. */
export const mobileUpcomingBookingsSchema=z.object({
 timezone:z.string().min(1).max(100),
 items:z.array(z.object({id:uuidSchema,number:z.number().int().nonnegative(),status:z.string().min(1).max(80),
  startsAt:isoDateTimeSchema,customer:z.string().min(1).max(300).nullable(),jobId:uuidSchema.nullable()}).strict()).max(100),
 truncated:z.boolean()
}).strict();
export const mobileUpcomingBookingsResponseSchema=mobileSuccessEnvelopeSchema(mobileUpcomingBookingsSchema);
export type MobileUpcomingBookings=z.infer<typeof mobileUpcomingBookingsSchema>;

export const mobileDashboardContextResponseSchema=mobileSuccessEnvelopeSchema(z.object({operationTypes:z.array(z.enum(["delivery","pickup"])).max(2),equipmentSummaries:z.array(z.string().min(1).max(300)).max(10).optional()}).strict());

export const dashboardWidgetIdSchema=z.enum(["operations","attention","upcoming","workforce","financial"]);
export const dashboardLayoutSchema=z.array(z.object({id:dashboardWidgetIdSchema,visible:z.boolean()}).strict()).min(4).max(5)
 .refine(items=>new Set(items.map(i=>i.id)).size===items.length,"Duplicate widget");
export const dashboardPreferenceWriteSchema=z.object({
 schemaVersion:z.literal(1),layout:dashboardLayoutSchema,expectedRevision:z.number().int().positive().safe().nullable()
}).strict();
export const dashboardPreferenceSchema=z.object({
 schemaVersion:z.literal(1),status:z.enum(["ok","conflict"]),layout:dashboardLayoutSchema,
 revision:z.number().int().positive().safe().nullable(),updatedAt:isoDateTimeSchema.nullable()
}).strict();
export const dashboardPreferenceResponseSchema=mobileSuccessEnvelopeSchema(dashboardPreferenceSchema);
export type DashboardPreference=z.infer<typeof dashboardPreferenceSchema>;

export const mobileFinancialDashboardSchema=z.object({
 schemaVersion:z.literal(1),available:z.boolean(),timezone:z.string().min(1),asOfDate:isoDateSchema,
 currency:z.string().regex(/^[A-Z]{3}$/).nullable(),
 collectedTodayCents:z.number().int().safe().nonnegative().nullable(),
 collectedMonthCents:z.number().int().safe().nonnegative().nullable(),
 outstandingCents:z.number().int().safe().nonnegative().nullable(),
 bookedMonthCents:z.number().int().safe().nonnegative().nullable(),
 confirmedMonthCount:z.number().int().safe().nonnegative().nullable(),
 upcoming30DayCents:z.number().int().safe().nonnegative().nullable()
}).strict().superRefine((value,ctx)=>{
 if(value.available&&!value.currency)ctx.addIssue({code:"custom",message:"Available financials require a currency"});
 if(!value.available&&[value.currency,value.collectedTodayCents,value.collectedMonthCents,value.outstandingCents,value.bookedMonthCents,value.confirmedMonthCount,value.upcoming30DayCents].some(v=>v!==null))
  ctx.addIssue({code:"custom",message:"Unavailable financials must contain null values"});
});
export const mobileFinancialDashboardResponseSchema=mobileSuccessEnvelopeSchema(mobileFinancialDashboardSchema);
export type MobileFinancialDashboard=z.infer<typeof mobileFinancialDashboardSchema>;

export const dashboardTechniciansSchema=z.object({
 techniciansClockedIn:z.number().int().safe().nonnegative()
}).strict();
export const dashboardTechniciansResponseSchema=mobileSuccessEnvelopeSchema(dashboardTechniciansSchema);

export const mobilePunchRequestSchema=z.object({
  requestId:z.string().uuid(),
  location:z.object({
    latitude:z.number().finite().min(-90).max(90),
    longitude:z.number().finite().min(-180).max(180),
    accuracy:z.number().finite().nonnegative(),
    timestamp:z.string().datetime({offset:true}),
  }).strict().optional(),
}).strict();
