-- Jira #82 Phase 4B: explicit receipt RPC ACL hardening and crash diagnostics.
-- Apply only after 20261208000300_mobile_push_receipt_reconciliation.sql.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
revoke all on function public.claim_inbound_message_push_receipts(integer,text) from public,anon,authenticated;
grant execute on function public.claim_inbound_message_push_receipts(integer,text) to service_role;
revoke all on function public.complete_inbound_message_push_receipt(uuid,text,text,jsonb,timestamptz,boolean,timestamptz) from public,anon,authenticated;
grant execute on function public.complete_inbound_message_push_receipt(uuid,text,text,jsonb,timestamptz,boolean,timestamptz) to service_role;
create or replace view public.mobile_push_receipt_exhaustion_diagnostics
with (security_invoker=false)
as
select id,business_id,message_id,device_registration_id,receipt_status,receipt_attempt_count,receipt_next_attempt_at,receipt_lease_owner,receipt_lease_expires_at,receipt_checked_at,updated_at
from public.inbound_message_push_outbox
where status='delivered' and receipt_status in ('pending','uncertain') and receipt_attempt_count>=6 and (receipt_lease_expires_at is null or receipt_lease_expires_at<now());
revoke all on table public.mobile_push_receipt_exhaustion_diagnostics from public,anon,authenticated;
grant select on table public.mobile_push_receipt_exhaustion_diagnostics to service_role;
do $$ declare claim_oid oid:=to_regprocedure('public.claim_inbound_message_push_receipts(integer,text)'); complete_oid oid:=to_regprocedure('public.complete_inbound_message_push_receipt(uuid,text,text,jsonb,timestamptz,boolean,timestamptz)'); begin
 if claim_oid is null or complete_oid is null then raise exception 'Receipt RPC signature assertion failed'; end if;
 if not has_function_privilege('service_role',claim_oid,'execute') or has_function_privilege('anon',claim_oid,'execute') or has_function_privilege('authenticated',claim_oid,'execute') then raise exception 'Receipt claim privilege assertion failed'; end if;
 if not has_function_privilege('service_role',complete_oid,'execute') or has_function_privilege('anon',complete_oid,'execute') or has_function_privilege('authenticated',complete_oid,'execute') then raise exception 'Receipt completion privilege assertion failed'; end if;
end $$;
commit;
