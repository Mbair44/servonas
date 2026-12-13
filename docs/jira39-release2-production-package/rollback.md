# Recovery and rollback

Do not drop tables, delete accepted evidence, rewrite financial snapshots, or
reverse applied migration identities. If verification fails, immediately keep
all three application feature gates false, stop further SQL, and restore the
previous application release.

Before any recovery, execute `backup.sql` and retain its exact function
definitions, MD5 definition hashes, owners, `prosecdef` values and `proacl`
values. Matthew observed the pre-migration MD5
`816198144f739203017400a108eb17f7` for
`public.claim_completed_job_payment_operation(uuid,uuid,uuid,text,text,uuid,uuid,bigint,text)`.
The reviewed forward-recovery script is
`recover-completed-job-payment-rpc.sql`; it restores the captured service-role
contract and does not restore from memory. Rerun `post-migration.sql` after
recovery.

For an abandoned refund claim, do not retry while its ledger row is pending.
Reconcile the provider outcome through the existing webhook/reconciliation path;
only a confirmed failed/canceled outcome may be moved to a retryable state.
Preserve all evidence, adjustment, refund-intent, ledger, audit, and fulfillment
rows for manual review.
