# Secure foundation release

## Temporary restrictions

The server reads `secure_foundation_rollout_control` without caching before
anonymous website creation, draft claim and custom-domain verification. Missing
configuration, missing table or a read error pauses these operations. Login,
guided onboarding, published sites, inventory and checkout remain available.
The provisioning migration creates the single row with `paused=true`.

As the database operator, use the Supabase SQL Editor after the provisioning
migration to change the switch. These are production writes and require release
approval. Confirm exactly one row is updated and read it back.

```sql
update public.secure_foundation_rollout_control set paused=true where id=true;
select * from public.secure_foundation_rollout_control where id=true;
```

After acceptance, resume with

```sql
update public.secure_foundation_rollout_control set paused=false where id=true;
select * from public.secure_foundation_rollout_control where id=true;
```

Only the operator may change the row. A paused claim retains its cookie for
retry after resumption. The switch controls the candidate application, not
older deployments. Before release, verify old deployment URLs cannot be used
to invoke legacy server actions, and allow in-flight requests to drain. If
this cannot be established, stop the release.

## Coordinated release

1. Obtain separate owner approval for merge, deployment and manual SQL.
   Record the current production deployment and confirm a rollback is available.
2. Deploy the validated candidate application first. Until the control table
   exists, the three affected operations fail closed. Verify public sites and
   checkout remain healthy, and verify the affected operations are paused.
3. Apply `20261218000100_secure_website_draft_claim.sql`, then
   `20261218000200_atomic_website_first_provisioning.sql` in the SQL Editor,
   wrapping each complete script in its own transaction.
   Verify each completed successfully before proceeding. Do not replay
   historical migrations or rely on the migration ledger alone.
4. Check effective grants on every original provisioner overload, wrapper
   execution rights, claim RPC and domain trigger. Confirm the switch is paused.
   Check all four existing domains remain published and connected.
5. Run disposable-tenant acceptance, then resume using the SQL above.
   Verify a disposable anonymous creation, claim and domain check.
6. Monitor application errors and public checkout. Keep production customer
   records and domain settings unchanged.

## Recovery

If a migration fails, leave the switch paused and stop. Inspect the effective
definitions and transaction outcome before retrying. If the application fails,
restore the recorded known-good deployment and restrict legacy onboarding and
domain verification until a compatible forward fix is ready. The old application
does not honor the switch and cannot verify domains through the new trigger.
Do not remove the trigger, restore client grants, or delete customer data.
If the control table exists, keep it paused. Escalate to the owner for any
forward migration or deployment.

## Local Muse environment

Use the disposable Supabase migration rehearsal on an isolated machine or CI
runner. The rehearsal script deliberately cleans up its database afterward.
For interactive acceptance, reproduce its generated migration directory in
a disposable local Supabase project, using the same normalization and fixtures
from `scripts/test-secure-foundation-chain.sh`. Point the local Next.js app
only at that local project. Use two local verified test accounts and set the
local control row to `paused=false` after testing the paused state.

Follow `secure-foundation-muse-acceptance.md`. Local host mapping or a disposable
test domain can exercise routing; real provider DNS/TLS verification requires
a separately authorized environment. No paid Vercel preview is needed for the
remaining application and database checks.
