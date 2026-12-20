# Phase 3F release preparation

## Candidate and scope

Base main at preparation: `99bf2ef5815b3e6deefaa5b9e83f1469bf09136d`.
Approved Phase 3E: `792ba602c1821c0659bc8a047f088e0fbfd60058`.
The release branch replays the approved stack on current main and retains the
original Phase 3A commit and PR #1192 history. Main's intervening PRs #1193–1195
remain in the ancestry. The original approved candidates and PR are unchanged.
No production action is authorized by this document.

## Ordered pending migrations

Apply only the migrations not already recorded in the actual production history,
in this dependency order, after reviewing their exact SQL and rehearsing them.

| Order | File | Purpose |
| --- | --- | --- |
| 1 | `20261219210000_website_builder_foundation.sql` | Opt-in tenant sites, drafts, revisions and pointers |
| 2 | `20261219235214_website_visual_editor.sql` | Editor validation, private media and entitlement checks |
| 3 | `20261220010644_website_visual_publishing.sql` | Checked publication, rollback and retention targets |
| 4 | `20261220032758_website_visual_public_renderer.sql` | Disabled rollout gate and audited explicit renderer switching |

These are the only new migrations relative to the reconciled main. Main also
contains `20261219223745_configurable_job_workflow.sql`. Check its recorded
version before release. If it is already applied, Phase 3A has an earlier
timestamp. Do not blindly run a broad migration push or repair history.
Rehearse the exact pending files and obtain approval for the migration tool's
out-of-order handling. Preserve the recorded history and do not rerun applied SQL.
Historical duplicate versions require the repository's reviewed normalization
procedure in disposable rehearsals; do not rename production migrations.

## Prerequisites and read-only preflight

Use a separately authorized read-only production session. No query below changes
data. Record counts and schema names without exporting customer content.

```sql
select version, name from supabase_migrations.schema_migrations
where version in ('20261219210000','20261219223745','20261219235214',
                  '20261220010644','20261220032758') order by version;
select to_regclass('public.businesses'), to_regclass('public.business_members'),
 to_regclass('public.business_entitlements'), to_regclass('public.inventory_items'),
 to_regclass('public.rental_inventory_categories'), to_regclass('public.business_website_settings'),
 to_regclass('public.website_builder_drafts'), to_regclass('public.booking_settings'),
 to_regclass('public.business_location_pages'), to_regclass('public.category_website_pages'),
 to_regclass('public.promotions'), to_regclass('public.marketing_pages'),
 to_regclass('storage.buckets'), to_regclass('storage.objects');
select to_regprocedure('auth.uid()'), to_regprocedure('public.is_business_member(uuid)'),
 to_regprocedure('public.has_business_role(uuid,text[])');
select id, public from storage.buckets where id='website-visual-media';
select table_schema,table_name,column_name,data_type from information_schema.columns
where table_schema='public' and table_name in
 ('business_entitlements','business_website_settings','inventory_items','booking_settings')
order by table_name,ordinal_position;
select count(*) as published_legacy_sites from public.business_website_settings where status='published';
```

Require a verified backup and tested restore procedure, reviewed migration history,
PostgreSQL/Supabase compatibility, storage privileges and role/RLS checks. Check
that no existing bucket with the proposed name is public. Review route collisions
and existing domain bindings. Validate the dedicated signing secret in the
secret manager without exposing its value. Capture a baseline of legacy renderer,
domain and booking behavior using authorized fixtures.

## Deployment sequence

1. Obtain separate owner approval for release. Freeze candidate SHA and verify
   all checks against that SHA. Keep public onboarding paused.
2. Rehearse exact pending SQL against a sanitized production-schema copy,
   including the existing main migrations. Verify RLS, storage and constraints.
3. Apply the four additive migrations in dependency order using the reviewed
   migration process. Verify history, private bucket, disabled rollout flag,
   unchanged legacy settings and absence of automatic site creation.
4. Deploy the application with `WEBSITE_VISUAL_PUBLIC_ENABLED` unset or false.
   Leave `website_visual_rollout.enabled` false. No renderer changes or domain
   changes occur. Existing websites and booking continue using legacy paths.
5. Run the production acceptance checklist. Enablement requires a separate
   owner decision and controlled per-tenant opt-in. No bulk migration is planned.

## Rollback

First disable the server environment gate and database rollout gate using the
approved operational process. This immediately restores legacy routing while
preserving revisions and assets. An authorized Owner/Admin can also restore an
individual site's legacy renderer with an audit event. Roll back the application
to the previous known-good version if necessary. Leave additive tables and
storage intact. Do not delete revisions, assets or legacy website data.
Database rollback or restoration requires separate incident review.

## Production acceptance checklist

- Confirm main, candidate, migration history and all required CI checks.
- Verify no tenant automatically opted in, no existing settings changed, and
  Copper State Bounce remains unchanged on its verified domain and booking flow.
- Verify Owner-only activation, Owner/Admin publish and rollback, tenant RLS,
  revision immutability, cross-tenant references and downgrade preservation.
- Exercise draft conflict handling, atomic publication and rollback, media
  privacy, signed URL expiry/renewal and published image delivery.
- Test five templates on hosted URLs, platform subdomains and verified custom
  domains. Check custom pages, 404s, canonical URLs, metadata and sitemaps.
- Verify live inventory and pricing, booking identity after slug changes, cache
  invalidation and responsive accessibility. Check legacy checkout and permissions.
- Confirm inventory, manual bookings, website publication, online bookings and
  Stripe remain independently usable. Verify Starter's ten manual bookings per
  billing cycle and idempotent retries in the disposable environment.
- Keep onboarding paused and both public renderer gates disabled until a
  separately authorized activation. Phase 3G remains out of scope.

## Migration SHA-256

- `20261219210000_website_builder_foundation.sql` — `c60bd3a795652d23aa6beeea49e0228a7620a00c01a20145bad0db79d1e6a1e0`
- `20261219235214_website_visual_editor.sql` — `7c4598b507b766a3ec8abdbe92f49764030deefa3f34b57a42bc1604f7143690`
- `20261220010644_website_visual_publishing.sql` — `82519c3e964df3bf293d9da6eac1bd5b6427423ee66f09394f13dfe6943b364f`
- `20261220032758_website_visual_public_renderer.sql` — `980430ccb0590ec98fd56361025c9a6e4f718066c3cb034678ed53d575d14be5`
