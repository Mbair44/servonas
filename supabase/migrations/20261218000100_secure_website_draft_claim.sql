-- Only the server may supply an authenticated user id. Never expose this RPC to clients.
create or replace function public.claim_website_builder_draft(p_token_hash text, p_user_id uuid)
returns table(business_id uuid, business_slug text, source text)
language plpgsql security definer set search_path = '' as $$
declare
 d public.website_builder_drafts%rowtype;
 b public.businesses%rowtype;
 u auth.users%rowtype;
begin
 if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' or p_user_id is null then
  raise exception 'Invalid claim' using errcode='42501';
 end if;
 select * into u from auth.users where id=p_user_id and email_confirmed_at is not null;
 if not found or u.email is null then raise exception 'Verified email required' using errcode='42501'; end if;
 select * into d from public.website_builder_drafts where token_hash=p_token_hash for update;
 if not found or d.expires_at<=now() or lower(coalesce(d.email,''))<>lower(u.email) then
  raise exception 'Invalid or expired claim' using errcode='42501';
 end if;
 select * into b from public.businesses where id=d.business_id and is_deleted=false for update;
 if not found then raise exception 'Invalid business' using errcode='42501'; end if;
 if d.claimed_by_user_id is not null then
  if d.claimed_by_user_id=p_user_id and b.owner_user_id=p_user_id and exists(
    select 1 from public.business_members m where m.business_id=b.id and m.user_id=p_user_id and m.role='owner'
  ) then return query select b.id,b.slug,d.source; return; end if;
  raise exception 'Draft already claimed' using errcode='42501';
 end if;
 if b.owner_user_id is not null or exists(select 1 from public.business_members m where m.business_id=b.id) then
  raise exception 'Business already owned' using errcode='42501';
 end if;
 update public.businesses set owner_user_id=p_user_id where id=b.id;
 insert into public.business_members(business_id,user_id,role) values(b.id,p_user_id,'owner');
 update public.website_builder_drafts set claimed_by_user_id=p_user_id,claimed_at=now(),current_step='claimed',updated_at=now() where id=d.id;
 update public.business_website_onboarding_states as w set current_step=case when d.current_step='style' then 'style' else 'preview' end,updated_by=p_user_id,updated_at=now() where w.business_id=b.id and w.source=d.source;
 if not found then raise exception 'Missing onboarding state'; end if;
 return query select b.id,b.slug,d.source;
end $$;
revoke all on function public.claim_website_builder_draft(text,uuid) from public,anon,authenticated;
grant execute on function public.claim_website_builder_draft(text,uuid) to service_role;

-- Connected status is provider evidence. Only privileged server operations may set it.
create function public.guard_website_domain_verification() returns trigger
language plpgsql set search_path = '' as $$
begin
 if new.domain_status='connected' and
    (tg_op='INSERT' or old.domain_status is distinct from new.domain_status
      or old.custom_domain is distinct from new.custom_domain)
    and current_user not in ('service_role','postgres','supabase_admin') then
  raise exception 'Domain verification requires trusted provider evidence' using errcode='42501';
 end if;
 return new;
end $$;
create trigger guard_website_domain_verification before insert or update on public.business_website_settings
for each row execute function public.guard_website_domain_verification();
