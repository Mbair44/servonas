# P0 RPC security hotfix

PR #1171 restricts direct client execution of the rental-parent and invoice-payment reconciliation functions. The owner-executed rental trigger and service-role billing/webhook callers retain access.

The unapplied migration is now `20261217040000_p0_rpc_security_hotfix.sql`. Main already owns version `20261217020000` for public rental date pricing. No existing main migration was renamed or changed. The SQL body of the hotfix is unchanged.

The P0 safeguards workflow verifies the unique version, native and embedded authorization, and the full disposable Supabase chain using the existing legacy fixture and normalization harness. The separate baseline comparison runs the same seven financial gate failures against current main and the candidate and fails if the failure names or count differ. The general financial job remains a separate gate and is not suppressed.

No production migration or merge is authorized by this report.
