# Castle Bounce House multi-day pricing check

The rental pricing API now distinguishes an item configured for one rental day from an unavailable/failed price lookup. A one-day restriction is returned with a clear explanation; pricing rules are not changed automatically.

Owner/admin navigation: **Workspace → Rental Inventory → Castle Bounce House → Edit → Item-specific rental pricing**. If **Override the business rental pricing** is off, the item inherits **Online Booking → Rental pricing**. If the override is on, inspect **Allow multi-day rentals**, **Maximum days**, **Standard period (hours)**, and **Additional-day price**. To offer two days, multi-day must resolve to true and maximum days must be blank or at least 2; the additional-day option must have a valid rule/flat amount.

Read-only settings query (substitute the tenant UUID):

```sql
select s.business_id,s.allow_multi_day_rentals as business_multi_day,s.max_rental_days as business_max_days,
       s.standard_rental_hours as business_period_hours,s.additional_day_pricing_type as business_additional_day_type,
       i.id,i.name,i.allow_multi_day_override,i.max_rental_days_override,
       i.standard_rental_hours_override,i.additional_day_pricing_type_override,
       i.additional_day_discount_percent_override,i.additional_day_flat_rate_cents_override
from public.booking_settings s
join public.inventory_items i on i.business_id=s.business_id
where s.business_id='00000000-0000-0000-0000-000000000000'::uuid
  and i.active and i.name ilike '%Castle Bounce House%';
```

If `allow_multi_day_override` is false, the item is intentionally one-day-only even when the business allows more days. If null, the business value applies. No production settings were inspected or modified as part of local implementation.
