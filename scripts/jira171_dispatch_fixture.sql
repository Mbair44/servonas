alter table auth.users add column deleted_at timestamptz, add column banned_until timestamptz;
alter table businesses add column owner_user_id uuid, add column is_deleted boolean not null default false;
create table business_members(business_id uuid,user_id uuid,role text,primary key(business_id,user_id));
create table employees(id uuid primary key,business_id uuid,auth_user_id uuid,is_active boolean,unique(business_id,id));
create table employee_mobile_notification_preferences(business_id uuid,employee_id uuid,receive_new_booking_notifications boolean not null default true,updated_at timestamptz default now(),updated_by uuid,primary key(business_id,employee_id));
create table mobile_device_registrations(id uuid primary key default gen_random_uuid(),business_id uuid,user_id uuid,installation_id text,expo_push_token text,is_active boolean default true,updated_at timestamptz default now(),deactivated_at timestamptz,unique(business_id,id));
create unique index fixture_installation on mobile_device_registrations(business_id,user_id,installation_id) where is_active and installation_id is not null;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function public.has_business_role(uuid,text[]) returns boolean language sql stable as $$select exists(select 1 from business_members where business_id=$1 and user_id=auth.uid() and role=any($2))$$;
alter table bookings add column assisted_request_key uuid;
-- Stand-in for the existing assisted creation RPC, including its zero-total path.
create function public.create_assisted_unpaid_booking_v1(
 p_business_id uuid,p_request_key uuid,p_items jsonb,p_details jsonb,p_bundle_id uuid,
 p_line_allocations jsonb,p_bundle_snapshot jsonb,p_selection_snapshot jsonb,
 p_package_price_cents integer,p_creation_mode text,p_mobile_quote jsonb)
returns table(booking_id uuid,booking_number bigint) language plpgsql as $$
begin
 insert into bookings(id,business_id,booking_number,status,total_cents,assisted_request_key)
 values(p_request_key,p_business_id,700,case when p_details->>'zero'='true' or
  (p_details ? 'subtotal' and coalesce((p_details->>'subtotal')::bigint,0)-coalesce((p_details->>'discount')::bigint,0)
   +coalesce((p_details->>'delivery')::bigint,0)+coalesce((p_details->>'tax')::bigint,0)=0) then 'confirmed' else 'pending_payment' end,
  case when p_details ? 'subtotal' then greatest(0,coalesce((p_details->>'subtotal')::bigint,0)-coalesce((p_details->>'discount')::bigint,0)
   +coalesce((p_details->>'delivery')::bigint,0)+coalesce((p_details->>'tax')::bigint,0)) when p_details->>'zero'='true' then 0 else 100 end,
  p_request_key) on conflict(id) do nothing;
 return query select b.id,b.booking_number from bookings b where b.business_id=p_business_id and b.assisted_request_key=p_request_key;
end;$$;
