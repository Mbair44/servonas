# Employee onboarding #128/#129/#130 acceptance coverage

This matrix records evidence required for the consolidated release. Repository
unit tests are not evidence for PostgreSQL transaction, RLS, or concurrency
claims; those rows require the disposable PostgreSQL harness or production
read-only verification after release.

| Criterion | Required evidence | Status |
|---|---|---|
| 128-A–J | Recruiting, direct creation, invitation link, resend, repeated/concurrent acceptance, refresh, and tenant isolation | Unverified: PostgreSQL/browser harness required |
| 129-A–K | Explicit technician intent, post-acceptance activation, assignment eligibility, capability denial, elevated-role denial, persistence, and cross-tenant checks | Unverified: PostgreSQL/browser harness required |
| 130-A–J | Required-name errors, preservation, successful save, refresh persistence, idempotent submit, authorization, and responsive browser checks | Partial: server validation/build verified; browser harness required |

The executable PostgreSQL identity/technician regression harness is
`scripts/employee_onboarding_identity_behavioral.sql` and runs in the
`phase1d-financial-validation.yml` workflow after the migration rehearsal.

## Read-only production preflight

```sql
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema='public'
  and table_name in ('business_invitations','employees','employee_onboarding','technician_profiles')
order by table_name, ordinal_position;

select conrelid::regclass as table_name, conname, pg_get_constraintdef(oid)
from pg_constraint
where conname in ('business_invitations_employee_fk','technician_profiles_business_member_unique');

select tg.tgname, tg.tgenabled, pg_get_triggerdef(tg.oid)
from pg_trigger tg
join pg_class c on c.oid=tg.tgrelid
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in ('business_members','business_invitations') and not tg.tgisinternal;
```

## Migration order and recovery

Apply `20261211150000_employee_invitation_identity_and_technician_intent.sql`
after the current main migrations and after the workforce-domain migration that
adds `technician_profiles.employee_id`. It is additive and does not repair
existing incomplete employees. If deployment verification fails, stop before
issuing new invitations and use forward recovery by correcting the failed
catalog object and rerunning the idempotent column/index/function statements;
do not delete employee or invitation rows.
