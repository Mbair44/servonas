create table checkout_seed_items(id text primary key, kind text not null, price_cents integer not null, christmas_cents integer);
insert into checkout_seed_items values
 ('20000000-0000-4000-8000-000000000001','rental',1000,1500),
 ('10000000-0000-4000-8000-000000000001','package',10000,13000),
 ('10000000-0000-4000-8000-000000000002','package',12000,15000);
create table checkout_seed_settings(id text primary key, tax_basis_points integer not null, deposit_percent integer not null);
insert into checkout_seed_settings values ('deposit',800,50),('full',800,100),('deferred',800,0),('free',0,0);
