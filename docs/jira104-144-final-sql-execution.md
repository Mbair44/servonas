# Jira #104 and #144 production SQL package

Candidate branch `codex/jira104-144-compatibility-power` contains the five complete SQL files below. Review the targeted mixed checkout query before execution. Do not execute migration 004 if its function definition does not contain the expected guards and anchors. The guarded migration itself also aborts if any anchor count differs.

## Ordered migration files

1. `supabase/migrations/20261215000200_jira104_144_power_configuration.sql`
2. `supabase/migrations/20261215000300_jira104_144_shared_resource_check.sql`
3. `supabase/migrations/20261215000400_jira104_144_mixed_accessories.sql`
4. `supabase/migrations/20261215000500_jira104_144_amendment_electrical.sql`
5. `supabase/migrations/20261215000600_jira104_144_legacy_bundle_accessories.sql`

Each file has its own transaction. Apply them in order during one coordinated checkout maintenance window. They are one-time scripts and are not safe to replay after partial completion. If any file errors, stop and inspect committed state before deciding recovery.

## Targeted production function check

This query reads only the effective mixed checkout acceptance function needed to review migration 004.

```sql
select pg_get_functiondef(
 'public.accept_mixed_checkout_quote(uuid,uuid,jsonb,jsonb,text)'::regprocedure
) as effective_mixed_checkout_function;
```

Before execution, confirm the returned definition contains the Jira #39 setup normalization and `Accepted setup service does not reconcile.` validation, tax snapshot reconciliation, payment allocation checks, quote fingerprint/idempotency behavior, seasonal offer checks, and exactly one occurrence of each expected patch anchor:

```text
coalesce(x->>'kind','') not in ('rental','package')
select * into strict reserved from public.reserve_mixed_package_booking(p_business,p_request,p_window,direct,packages);
```

Migration 004 replaces only the accepted line kind filter and adds accessory attachment immediately after reservation. It retains the rest of the production function body. It asserts setup, payment, fingerprint, Stripe key, seasonal and anchor markers before replacing the function. Any mismatch raises an exception inside the migration transaction.

## Copper State Bounce generator configuration

After migration 002 commits, configure catalog add-on `3d4011f3-c36e-48ac-bf76-3b248580be2f` for business `cb25acc0-3623-4c06-9041-89a88f4ad6ed`. Matthew will identify the existing active inventory item for the physical generator. Do not create a new inventory item or guess its ID or electrical ratings.

First inspect the tenant's active inventory and generator component requirements, then confirm which inventory item represents the generator and that its stock quantity is one:

```sql
select i.id,i.name,i.stock_quantity,i.active
from public.inventory_items i
where i.business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'
  and i.active
order by i.name;

select r.listing_inventory_item_id,r.resource_inventory_item_id,
       r.quantity_required,resource.name,resource.stock_quantity,resource.active
from public.rental_listing_inventory_requirements r
join public.inventory_items resource
  on resource.id=r.resource_inventory_item_id and resource.business_id=r.business_id
where r.business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'
order by r.listing_inventory_item_id,r.resource_inventory_item_id;
```

Use the existing business-approved inventory item and verified equipment specifications in the profile row below. Supply the manufacturer/nameplate running watts, surge watts, voltage, and circuit values. Circuit objects require voltage, amps and outlet count. Add surgeAmps when verified. The values shown as placeholders must be replaced before execution.

```sql
insert into public.rental_generator_profiles
 (business_id,catalog_id,inventory_item_id,running_watts,surge_watts,voltage,circuits)
values
 ('cb25acc0-3623-4c06-9041-89a88f4ad6ed',
  '3d4011f3-c36e-48ac-bf76-3b248580be2f',
  '<Matthew-confirmed-existing-generator-inventory-item-uuid>',
  <verified-running-watts>,<verified-surge-watts>,<verified-voltage>,
  '[{"voltage":<verified-voltage>,"amps":<verified-circuit-amps>,"surgeAmps":<verified-surge-amps>,"outlets":<verified-outlet-count>}]'::jsonb)
on conflict (business_id,catalog_id) do update set
 inventory_item_id=excluded.inventory_item_id,
 running_watts=excluded.running_watts,
 surge_watts=excluded.surge_watts,
 voltage=excluded.voltage,
 circuits=excluded.circuits,
 updated_at=now();
```

The profile trigger checks that the catalog and inventory rows belong to the supplied business, the catalog is a generator, and the physical inventory item is active. Ensure the selected generator listing has its existing `rental_listing_inventory_requirements` configured to consume the physical generator resource. Migration 002's checkout trigger rejects generator add-ons until the mapping and resource requirements are complete. Keep checkout paused during this configuration step.

Before reopening multi-tenant checkout, also identify every active, customer-visible generator add-on. Each offered generator needs an inventory and electrical profile, or it must be made unavailable through the existing authorized catalog controls until configured:

```sql
select c.business_id,c.id,c.name,c.is_active,c.customer_visible,c.visibility,
       p.inventory_item_id
from public.job_addon_catalog c
left join public.rental_generator_profiles p
  on p.business_id=c.business_id and p.catalog_id=c.id
where c.is_power_generator and c.is_active and c.customer_visible
  and c.visibility='public_future'
order by c.business_id,c.name;
```

## Deployment sequence

1. Pause public checkout for the maintenance window.
2. Run the targeted mixed function query and review its full result.
3. Apply migration 002.
4. Immediately configure and verify the generator profile and resource requirement mapping above.
5. Apply migrations 003, 004, 005 and 006 in order.
6. Run the read-only verification queries below.
7. Deploy the application version containing the matching #104/#144 code.
8. Complete authorized acceptance checks, then reopen checkout.

Do not deploy the new application before its schema exists. Do not reopen checkout before the generator mapping, shared reservation checks, and application rollout are complete.

## Read-only verification

The first query should return the configured catalog-to-inventory link, active inventory with quantity one, populated electrical specifications, and at least one physical component requirement. A row from the second query is a failure requiring checkout to remain paused.

```sql
select c.business_id,c.id as catalog_id,c.is_active,c.customer_visible,
       p.inventory_item_id,i.name as inventory_name,i.stock_quantity,i.active as inventory_active,
       p.running_watts,p.surge_watts,p.voltage,p.circuits,
       count(r.resource_inventory_item_id) as resource_count
from public.job_addon_catalog c
left join public.rental_generator_profiles p
  on p.business_id=c.business_id and p.catalog_id=c.id
left join public.inventory_items i
  on i.id=p.inventory_item_id and i.business_id=p.business_id
left join public.rental_listing_inventory_requirements r
  on r.business_id=p.business_id and r.listing_inventory_item_id=p.inventory_item_id
where c.business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'
  and c.id='3d4011f3-c36e-48ac-bf76-3b248580be2f'
group by c.business_id,c.id,c.is_active,c.customer_visible,p.inventory_item_id,
 i.name,i.stock_quantity,i.active,p.running_watts,p.surge_watts,p.voltage,p.circuits;

select c.business_id,c.id as catalog_id,p.inventory_item_id
from public.job_addon_catalog c
left join public.rental_generator_profiles p
  on p.business_id=c.business_id and p.catalog_id=c.id
left join public.inventory_items i
  on i.id=p.inventory_item_id and i.business_id=p.business_id
where c.is_power_generator
  and (p.inventory_item_id is null or i.active is distinct from true);
```

The second query should return no rows. Check installed reservation and refresh triggers, then verify that the mixed function retained its existing logic and now calls the accessory attachment function:

```sql
select n.nspname,c.relname,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid,true) as definition
from pg_trigger t
join pg_class c on c.oid=t.tgrelid
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and not t.tgisinternal
  and (t.tgname like '%generator%' or t.tgname like '%electrical%'
       or t.tgname='booking_inventory_reservations_amendment_hold_guard')
order by c.relname,t.tgname;

select pg_get_functiondef(
 'public.accept_mixed_checkout_quote(uuid,uuid,jsonb,jsonb,text)'::regprocedure
) as effective_mixed_checkout_function;

select to_regprocedure('public.assert_rental_resource_available(uuid,uuid,bigint,timestamp with time zone,timestamp with time zone,integer)') as shared_resource_check,
       to_regprocedure('public.refresh_customer_generator_inventory()') as generator_update_reservation,
       to_regprocedure('public.refresh_booking_electrical_snapshot(uuid,uuid,text)') as amendment_snapshot_refresh,
       to_regprocedure('public.create_bundle_booking_with_accessories(uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,integer,integer,integer,integer,jsonb)') as legacy_bundle_accessories;
```

Expected results: reservation and electrical triggers are enabled, all listed function signatures resolve, the amended mixed acceptance definition includes accessory attachment while retaining the reviewed production logic, and no generator offer lacks active inventory mapping. These are structural checks. They do not replace authorized browser/mobile acceptance.

## Dependencies and recovery

Migrations 002 and 003 reuse `booking_inventory_reservations`, its existing amendment hold trigger, advisory resource locks, blocked dates, and overlap window rules. They do not create a second generator reservation ledger. Migration 003 also keeps the production allocator body surrounding the verified lock and capacity anchors, preserving existing Christmas pricing and other allocation logic.

Migrations 005 and 006 depend on amendment tables and the existing bundle allocator. They add snapshot refresh/history and call the existing bundle booking RPC before attaching accessories. Stop if any migration fails or any post-migration query differs from the expected result. Record the error and inspect database state before preparing a recovery script. Do not replay the five files as a group after partial application.
