# Issue #99 production execution

The owner must supply the approved eight-record JSON attachment before this SQL is generated. The JSON must contain the columns documented by `scripts/generate_issue99_production_sql.sh`, including tenant-scoped IDs, exact Stripe identities, approved snapshots, fees, and historical `paid_at` timestamps.

Generate the executable SQL deterministically:

```sh
scripts/generate_issue99_production_sql.sh approved-issue99-targets.json issue-99-production-repair.sql
shasum -a 256 scripts/phase2a_historical_batch_repair_body.sql
```

Review every target and Stripe identity, run the generated file in the approved production transaction session, and inspect all assertions. It defaults to `ROLLBACK`. After fresh Stripe confirmation and explicit owner approval only, change the final `rollback;` to `commit;`; do not change the shared body.

The generated file must be executed from the repository root because it includes the shared body with `\i scripts/phase2a_historical_batch_repair_body.sql`.
