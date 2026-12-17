# Jira 171 Phase 4C release review

## Proposed release sequence

Use the exact approved head of PR 1166. Record its SHA and successful CI run in the release record before starting. The branch has Vercel deployment disabled in `vercel.json`. Merging is a separate authorization and may trigger the normal production deployment.

1. Obtain Matthew's explicit Phase 5A approval. Verify main and the approved SHA, review the merge diff, and confirm the targeted CI run passed for that SHA.
2. Check the linked Supabase project identity and migration history. Run the read-only checks below. Run `supabase migration list --linked` and `supabase db push --linked --dry-run` from the approved checkout. Stop if the pending list contains unexpected migrations.
3. After separate migration authorization, apply the following pending migrations in order with `supabase db push --linked`. Verify the exact applied list and schema before deploying the backend.
   - `20261217000300_jira171_booking_confirmation_events.sql`
   - `20261217000400_jira171_booking_dispatch.sql`
   - `20261217013000_jira171_appointment_acceptance.sql`
   Check whether `20261217003418_jira39_unpaid_pending_payment_guard.sql` is already applied. If pending, review and apply it in timestamp order before the appointment migration. Verify all prerequisites from main are present.
4. Confirm the singleton is disabled. Deploy the approved backend using the authorized production release process. Verify the deployed SHA and disabled state. Check existing customer messaging and booking confirmation.
5. After separate mobile publication authorization, verify the production iOS binary runtime against the candidate using the EAS production environment and fingerprint tools. For the verified matching runtime, publish from `apps/mobile` with `eas update --channel production --environment production --platform ios --message "Jira 171 approved <SHA>"`. Verify the update group, runtime and production branch with EAS. Launch and verify the update on Matthew's device. Keep Android physical acceptance under Jira 123.
6. Older clients may show the alert and ignore booking navigation. Verify existing message taps still work. Confirm no restricted financial details are included for unauthorized recipients. Devices can remain on older code after an OTA is published.
7. Obtain Matthew's explicit activation authorization for all eligible tenants. Enable the singleton with the reviewed SQL below. Its trigger creates a fresh activation watermark. Suppressed and historical events stay suppressed.
8. Use Copper State Bounce for controlled acceptance. Monitor event uniqueness, delivery status, tickets, receipts and dispatch timing. Verify foreground, background, cold start, workspace switching, privacy and opt-out.
9. If problems arise, disable booking delivery immediately with the SQL below. Existing message delivery and booking confirmation remain independent. Keep durable records for diagnosis. Roll back the backend to a compatible approved SHA if needed. Review migration dependencies before any database rollback. Do not replay suppressed events. Reactivation requires fresh authorization.

## Read-only checks

```sql
select to_regclass('public.bookings'), to_regclass('public.jobs'),
       to_regclass('public.booking_settings'), to_regclass('public.invoices'),
       to_regclass('public.mobile_device_registrations');
select version from supabase_migrations.schema_migrations
where version in ('20261217000300','20261217000400','20261217003418','20261217013000')
order by version;
select singleton, enabled, installed_at, activated_at
from public.booking_notification_control;
select to_regprocedure('public.confirm_registered_service_job(uuid,uuid,uuid,text)'),
       to_regprocedure('public.resolve_booking_appointment_offer(text,boolean)');
select business_id, booking_id, event_type, count(*)
from public.booking_confirmation_events where booking_id is not null
group by business_id, booking_id, event_type having count(*) > 1;
select business_id, service_job_id, event_type, count(*)
from public.booking_confirmation_events where service_job_id is not null
group by business_id, service_job_id, event_type having count(*) > 1;
select state, count(*) from public.booking_confirmation_events group by state;
select status, count(*), count(ticket_id) as with_ticket
from public.booking_push_deliveries group by status;
select event_id, installation_id, count(*) from public.booking_push_deliveries
group by event_id, installation_id having count(*) > 1;
select e.id, e.confirmed_at, min(d.created_at) as first_delivery_created_at
from public.booking_confirmation_events e
join public.booking_push_deliveries d on d.event_id=e.id
where e.confirmed_at >= now() - interval '1 hour'
group by e.id, e.confirmed_at order by e.confirmed_at desc;
```

Run schema-dependent queries after migrations. Inspect grants and RLS against `scripts/jira171_full_chain_assert.sql` during the approved verification.

## Proposed writes requiring separate authorization

```sql
-- Activate after Matthew approves and the singleton is verified disabled.
update public.booking_notification_control set enabled=true
where singleton and not enabled returning enabled, activated_at;

-- Emergency stop.
update public.booking_notification_control set enabled=false
where singleton returning enabled, activated_at;
```

## Acceptance assignments

- Muse checks customer checkout, manual and appointment confirmation, owner and administrator settings, manager authorization, privacy and tenant isolation in the browser.
- Matthew checks physical iOS delivery, authorized totals, navigation, foreground, background and cold start, workspace switching, private previews, opt-out and existing messages.
- Codex checks migration history, deployed SHA, disabled state before activation, event uniqueness, dispatch timing, ticket and receipt status, retry behavior and emergency disablement.

## Appointment handling

Missed-call recovery sends a proposal link. The customer must explicitly accept. Payment, scheduling and approval checks determine whether the job can be confirmed. Staff assistant proposals use the same link and preserve the staff creator. A customer-originated missed-call offer preserves customer origin. A changed appointment window requires a fresh offer. The link expires after 48 hours. Server key rotation invalidates outstanding links.
