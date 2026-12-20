-- Configure the Before User Created hook separately after approval.
begin;
create table public.auth_registration_permits (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  email text not null check (email = lower(btrim(email)) and email <> ''),
  expires_at timestamptz not null
);
alter table public.auth_registration_permits enable row level security;
revoke all on public.auth_registration_permits from public, anon, authenticated, service_role;
grant insert on public.auth_registration_permits to service_role;
create index auth_registration_permits_expiry_idx on public.auth_registration_permits(expires_at);

-- The metadata field carries an opaque proof. Authorization requires a matching,
-- unexpired server-issued record, consumed once under a row lock.
create function public.phase3g8_before_user_created(event jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  paused boolean;
  v_email text := lower(btrim(coalesce(event->'user'->>'email','')));
  proof text := coalesce(event->'user'->'user_metadata'->>'phase3g8_invite_proof','');
  consumed text;
begin
  select c.paused into paused from public.secure_foundation_rollout_control c where c.id=true;
  if paused is false then return '{}'::jsonb; end if;
  if paused is true and v_email<>'' and proof ~ '^[0-9a-f]{64}$' then
    delete from public.auth_registration_permits where expires_at<=now();
    delete from public.auth_registration_permits
      where token_hash=encode(sha256(convert_to(proof,'UTF8')),'hex')
        and email=v_email and expires_at>now()
      returning token_hash into consumed;
    if consumed is not null then return '{}'::jsonb; end if;
  end if;
  return jsonb_build_object('error',jsonb_build_object('http_code',403,
    'message','Public registration is temporarily unavailable. Existing customers can sign in.'));
end $$;
revoke all on function public.phase3g8_before_user_created(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.phase3g8_before_user_created(jsonb) to supabase_auth_admin;
commit;
