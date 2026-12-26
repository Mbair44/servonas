-- Disposable database only. The account is supplied through a psql variable.
alter table public.businesses add column name text;
update public.businesses set name='Jira 183 Synthetic Rental' where id='00000000-0000-0000-0000-000000000001';
create table public.business_payment_accounts (
 business_id uuid not null references public.businesses(id),
 provider text not null, provider_account_id text not null,
 charges_enabled boolean not null, payouts_enabled boolean not null,
 onboarding_status text not null, primary key(business_id,provider)
);
insert into public.business_payment_accounts values (
 '00000000-0000-0000-0000-000000000001','stripe',:'stripe_account',true,true,'complete'
);
