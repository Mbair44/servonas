# Staged cron recovery

Every production cron route requires both the Vercel `CRON_SECRET` bearer
header and `CRON_RECOVERY_ALLOWLIST`. The allowlist is evaluated after secret
authentication and is fail-closed when missing, empty, malformed, or containing
an unknown job name.

During push recovery, configure the sensitive production variable as:

```text
CRON_RECOVERY_ALLOWLIST=mobile-inbound-push
```

This permits only the push worker. Do not replay terminal push failures,
uncertain submissions, or quarantined payment operations.

After each other cron queue has been reviewed and approved, either add its
exact route name as a comma-separated value or deliberately restore normal
operation with:

```text
CRON_RECOVERY_ALLOWLIST=*
```

Changing this variable requires a new production deployment before Vercel
functions observe it. Authentication remains mandatory in every mode.
