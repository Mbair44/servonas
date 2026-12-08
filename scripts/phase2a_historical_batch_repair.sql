-- Synthetic-only wrapper; the transaction body is shared with production.
\i scripts/phase2a_historical_batch_targets_synthetic.sql
\i scripts/phase2a_historical_batch_repair_body.sql
select 'historical_batch_repair: PASS' as result;
rollback;
