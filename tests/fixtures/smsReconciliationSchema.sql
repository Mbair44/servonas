create role anon;
create role authenticated;
create role service_role;
create table public.businesses(id uuid primary key);
create table public.customers(id uuid primary key,business_id uuid references businesses);
create table public.business_twilio_accounts(id uuid primary key,business_id uuid references businesses,twilio_subaccount_sid text unique);
create table public.customer_messages(
 id uuid primary key default gen_random_uuid(),business_id uuid not null references businesses,
 customer_id uuid references customers,counterparty_phone_e164 text,direction text,provider text,provider_message_id text,
 body text,status text,source_type text,sent_at timestamptz,created_at timestamptz,updated_at timestamptz,
 unique(provider,provider_message_id),unique(business_id,id)
);
create table public.customer_message_attachments(
 id uuid primary key,business_id uuid references businesses,message_id uuid references customer_messages,
 outbound_request_id uuid,ordinal smallint check(ordinal>=0 and ordinal<10),direction text,
 processing_status text,updated_at timestamptz,unique(message_id,ordinal),unique(outbound_request_id,ordinal),
 foreign key(business_id,message_id) references customer_messages(business_id,id)
);
