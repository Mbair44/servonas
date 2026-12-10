# Rollback

Do not drop tables, delete accepted evidence, rewrite financial snapshots, or
reverse applied migration identities. If verification fails, immediately keep
all three application feature gates false, stop further SQL, and restore the
previous application release. Preserve the evidence, adjustment, refund-intent,
audit, and fulfillment rows for manual review. Any corrective SQL or function
replacement requires a separately reviewed forward migration and Matthew’s
approval.
