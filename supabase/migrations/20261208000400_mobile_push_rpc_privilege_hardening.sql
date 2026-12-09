-- Jira #82 Phase 4A P0 security remediation.
-- Worker RPCs are callable only by trusted server infrastructure.
-- Mobile registration/deactivation remain authenticated-user operations.
begin;

revoke all on function public.enqueue_inbound_message_push_intents(uuid,uuid) from public, anon, authenticated;
grant execute on function public.enqueue_inbound_message_push_intents(uuid,uuid) to service_role;
revoke all on function public.claim_inbound_message_push_outbox(integer,text) from public, anon, authenticated;
grant execute on function public.claim_inbound_message_push_outbox(integer,text) to service_role;
revoke all on function public.reconcile_recent_inbound_message_push_intents(integer) from public, anon, authenticated;
grant execute on function public.reconcile_recent_inbound_message_push_intents(integer) to service_role;
revoke all on function public.begin_inbound_message_push_submission(uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.begin_inbound_message_push_submission(uuid,text,uuid) to service_role;
revoke all on function public.complete_inbound_message_push_submission(uuid,text,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.complete_inbound_message_push_submission(uuid,text,uuid,text,jsonb) to service_role;
revoke all on function public.quarantine_expired_inbound_message_push_submissions() from public, anon, authenticated;
grant execute on function public.quarantine_expired_inbound_message_push_submissions() to service_role;

-- Preserve legitimate authenticated mobile-device API access.
revoke all on function public.register_mobile_device(uuid,text,text) from public, anon;
grant execute on function public.register_mobile_device(uuid,text,text) to authenticated;
revoke all on function public.deactivate_mobile_devices(uuid,text) from public, anon;
grant execute on function public.deactivate_mobile_devices(uuid,text) to authenticated;

commit;
