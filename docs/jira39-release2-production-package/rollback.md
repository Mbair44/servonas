# Recovery and rollback

Do not drop tables, delete accepted evidence, rewrite financial snapshots, or
reverse applied migration identities. If verification fails, immediately keep
all three application feature gates false, stop further SQL, and restore the
previous application release.

Before any recovery, export the exact function definitions, SHA-256 hashes,
owners, `prosecdef` values and `proacl` values returned by `preflight.sql`.
Do not restore an old financial RPC from memory. Matthew must use a reviewed
forward migration that replaces the affected function, restores the captured
owner/security/ACL contract, and then reruns `post-migration.sql`.

For an abandoned refund claim, do not retry while its ledger row is pending.
Reconcile the provider outcome through the existing webhook/reconciliation path;
only a confirmed failed/canceled outcome may be moved to a retryable state.
Preserve all evidence, adjustment, refund-intent, ledger, audit, and fulfillment
rows for manual review.
