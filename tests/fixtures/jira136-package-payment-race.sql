insert into bookings(id,business_id,job_id,status,updated_at,rental_starts_at,rental_ends_at,subtotal_cents,
 discount_cents,tax_cents,total_cents,delivery_fee_cents,amount_paid_cents,refunded_cents,balance_due_cents,
 tax_snapshot,assisted_pricing_snapshot,customer_id)
select md5('racebooking')::uuid,business_id,md5('racejob')::uuid,'confirmed','2026-12-19 21:15Z',
 '2027-01-25 07:00Z','2027-01-26 06:59Z',5500,0,320,4170,0,2085,0,2085,
 tax_snapshot,'{"subtotalCents":5500,"discountCents":1650,"totalCents":4170}'::jsonb,customer_id
from bookings where id=md5('booking')::uuid;
insert into jobs(id,business_id,status,is_deleted) values(md5('racejob')::uuid,md5('business')::uuid,'scheduled',false);
insert into booking_bundle_selections select md5('racebundle')::uuid,business_id,md5('racebooking')::uuid,
 bundle_snapshot,selection_snapshot,5500,1000 from booking_bundle_selections where booking_id=md5('booking')::uuid;
insert into booking_inventory_reservations(business_id,booking_id,resource_inventory_item_id,quantity,rental_starts_at,rental_ends_at)
 values(md5('business')::uuid,md5('racebooking')::uuid,md5('table')::uuid,2,'2027-01-25 07:00Z','2027-01-26 06:59Z'),
 (md5('business')::uuid,md5('racebooking')::uuid,md5('chair')::uuid,16,'2027-01-25 07:00Z','2027-01-26 06:59Z');
insert into booking_amendments(id,business_id,booking_id,amendment_type,pricing_snapshot,proposal_payload,proposal_fingerprint,actor_user_id)
 select md5('raceamendment')::uuid,business_id,md5('racebooking')::uuid,'add_items',pricing_snapshot,proposal_payload,proposal_fingerprint,actor_user_id
 from booking_amendments where id=md5('amendment')::uuid;
insert into booking_amendment_revisions values(md5('racerevision')::uuid,md5('business')::uuid,md5('racebooking')::uuid,
 md5('raceamendment')::uuid,'ready_to_commit',now()+interval '1 hour','2026-12-19 21:15:00+00',repeat('b',64));
insert into booking_amendment_acceptances select business_id,md5('racerevision')::uuid,expires_at,invalidated_at,
 agreement_fingerprint,displayed_summary_hash,acceptance_method,customer_id,acceptance_reason,method_details,actor_user_id from booking_amendment_acceptances where revision_id=md5('revision')::uuid;
insert into booking_amendment_financial_snapshots select business_id,md5('racerevision')::uuid,financial_fingerprint,tax_snapshot
 from booking_amendment_financial_snapshots where revision_id=md5('revision')::uuid;
