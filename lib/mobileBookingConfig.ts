import type { SupabaseClient } from "@supabase/supabase-js";

const bookingStatuses = ["pending_payment", "paid", "confirmed", "cancelled", "expired", "refunded"] as const;

/**
 * Reads persisted booking configuration only. The supplied client must be the
 * caller's RLS-bound mobile client; every query is additionally tenant scoped.
 */
export async function loadMobileBookingConfig(db: SupabaseClient, businessId: string) {
  const [business, booking, delivery, availability, blackouts, taxRates, billing, discounts, pricing] = await Promise.all([
    db.from("businesses").select("id,industry_profile,timezone,tax_rate").eq("id", businessId).maybeSingle(),
    db.from("booking_settings").select("enabled,timezone,minimum_notice_hours,maximum_days_ahead,buffer_minutes,auto_confirm,collect_address,daily_appointment_limit,intake_questions,rental_deposit_percent,rental_duration_minutes,standard_rental_hours,allow_multi_day_rentals,additional_day_pricing_type,additional_day_discount_percent,additional_day_flat_rate_cents,max_rental_days,allow_extended_rental,additional_hour_price_cents,overnight_available,overnight_price_cents,allow_same_day_multiple_bookings,enforce_minimum_notice_for_staff_job_updates").eq("business_id", businessId).maybeSingle(),
    db.from("delivery_fee_settings").select("enabled,pricing_method,free_radius_miles,per_mile_rate_cents,minimum_fee_cents,maximum_distance_miles,outside_area_action,long_distance_fee_cents,delivery_taxable,tiers").eq("business_id", businessId).maybeSingle(),
    db.from("booking_availability").select("weekday,start_time,end_time").eq("business_id", businessId).eq("active", true).order("weekday").order("start_time"),
    db.from("booking_blackouts").select("starts_at,ends_at,reason").eq("business_id", businessId).order("starts_at"),
    db.from("tax_rates").select("id,name,rate_basis_points,is_default,jurisdiction_notes").eq("business_id", businessId).eq("is_active", true).eq("is_deleted", false).order("name"),
    db.from("business_billing_settings").select("tax_enabled,default_tax_rate_basis_points,tax_calculation_method,tax_display_mode,default_invoice_item_taxable").eq("business_id", businessId).maybeSingle(),
    db.from("discounts").select("id,name,code,discount_type,discount_value,applies_to,application_method,minimum_subtotal_cents,starts_at,expires_at,usage_limit,per_customer_limit,first_time_customer_only,tiers").eq("business_id", businessId).eq("is_active", true).order("created_at"),
    db.from("business_pricing_profiles").select("plan_key,rollout_enabled").eq("business_id", businessId).maybeSingle(),
  ]);

  const results = [business, booking, delivery, availability, blackouts, taxRates, billing, discounts, pricing];
  if (results.some((result) => result.error)) throw new Error("Booking configuration is temporarily unavailable.");
  if (!business.data) return null;

  return {
    bookingTypes: { rental: business.data.industry_profile === "party_rental", service: true },
    timezone: booking.data?.timezone ?? business.data.timezone,
    delivery: delivery.data,
    customFields: booking.data?.intake_questions ?? [],
    tax: { businessRate: business.data.tax_rate, rates: taxRates.data ?? [], billing: billing.data },
    discounts: discounts.data ?? [],
    deposit: booking.data ? { rentalDepositPercent: booking.data.rental_deposit_percent } : null,
    bookingStatuses,
    scheduling: booking.data ? {
      minimumNoticeHours: booking.data.minimum_notice_hours,
      maximumDaysAhead: booking.data.maximum_days_ahead,
      bufferMinutes: booking.data.buffer_minutes,
      autoConfirm: booking.data.auto_confirm,
      collectAddress: booking.data.collect_address,
      dailyAppointmentLimit: booking.data.daily_appointment_limit,
      rentalDurationMinutes: booking.data.rental_duration_minutes,
      standardRentalHours: booking.data.standard_rental_hours,
      allowMultiDayRentals: booking.data.allow_multi_day_rentals,
      additionalDayPricingType: booking.data.additional_day_pricing_type,
      additionalDayDiscountPercent: booking.data.additional_day_discount_percent,
      additionalDayFlatRateCents: booking.data.additional_day_flat_rate_cents,
      maxRentalDays: booking.data.max_rental_days,
      allowExtendedRental: booking.data.allow_extended_rental,
      additionalHourPriceCents: booking.data.additional_hour_price_cents,
      overnightAvailable: booking.data.overnight_available,
      overnightPriceCents: booking.data.overnight_price_cents,
      allowSameDayMultipleBookings: booking.data.allow_same_day_multiple_bookings,
      enforceMinimumNoticeForStaffJobUpdates: booking.data.enforce_minimum_notice_for_staff_job_updates,
      availability: availability.data ?? [],
      blackouts: blackouts.data ?? [],
    } : null,
    manualBookingEntitlement: pricing.data ? { planKey: pricing.data.plan_key, rolloutEnabled: pricing.data.rollout_enabled } : null,
  };
}
