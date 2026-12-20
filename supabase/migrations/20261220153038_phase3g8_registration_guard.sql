-- Enable this function as the Supabase Before User Created Auth hook before rollout.
-- Existing sign-ins never invoke this hook. Invitations still require email verification
-- and the existing invitation acceptance checks before granting workspace access.
begin;
create function public.phase3g8_before_user_created(event jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  paused boolean;
  v_email text := lower(btrim(coalesce(event->'user'->>'email','')));
begin
  select c.paused into paused from public.secure_foundation_rollout_control c where c.id=true;
  if paused is false then return '{}'::jsonb; end if;
  if v_email<>'' and (
    exists(select 1 from public.business_invitations i where lower(i.email)=v_email
      and i.accepted_at is null and i.revoked_at is null and i.expires_at>now())
    or exists(select 1 from public.platform_business_owner_setups s where lower(s.owner_email)=v_email
      and s.owner_status in ('not_invited','invited'))
  ) then return '{}'::jsonb; end if;
  return jsonb_build_object('error',jsonb_build_object('http_code',403,
    'message','Public registration is temporarily unavailable. Existing customers can sign in.'));
end $$;
revoke all on function public.phase3g8_before_user_created(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.phase3g8_before_user_created(jsonb) to supabase_auth_admin;
commit;
