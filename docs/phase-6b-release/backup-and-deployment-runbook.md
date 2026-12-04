# Controlled deployment runbook

## Fresh logical backup

Obtain an authorized database connection string from the production secret store; never paste it into chat or commit it. On an encrypted local volume:

```sh
umask 077
backup_dir="$(mktemp -d /private/tmp/servonas-prod-backup.XXXXXX)"
pg_dump --format=custom --no-owner --no-privileges --verbose \
  --file="$backup_dir/servonas-production-$(date -u +%Y%m%dT%H%M%SZ).dump" \
  "$PRODUCTION_DATABASE_URL"
pg_restore --list "$backup_dir"/*.dump > "$backup_dir/contents.list"
shasum -a 256 "$backup_dir"/*.dump > "$backup_dir/SHA256SUMS"
```

`pg_dump` covers database schema/data visible to the connection, not Supabase Storage objects, provider secrets, or external Stripe state. Separately record Storage object inventory/backup through the authorized Storage process. A logical dump is not equivalent to Supabase physical/PITR restoration. Because PITR is disabled, a maintenance window or temporary write restriction is required to minimize records created after the dump that would be lost in a restoration. Prefer transactional failure recovery or forward fixes over restoring an older dump.

## Coordinated sequence

1. Verify daily backup status and complete the fresh logical dump.
2. Run `production-targeted-verification.sql` and compare all results with the planned batches.
3. Confirm the two global gates are `false` and both allow-lists are empty/unset.
4. During an approved maintenance window, apply `01-package-admin.sql`, verify tables/columns/grants, then `02-mixed-checkout.sql`, verify functions, then `03-setup-manifest-reporting-seo.sql`, and finally `04-tracked-migrations.sql` only if the targeted checks prove those revisions are absent.
5. Deploy the application whose code matches the applied schema. Do not run the old application against a schema after permission/function changes unless the compatibility checks explicitly pass.
6. Run post-migration read-only verification and the first-ten smoke tests.

Rollback means application rollback plus database forward-recovery or authorized restoration; reverting code does not reverse migrations. Stop on any unexpected grant/RLS change, function-signature mismatch, individual checkout regression, duplicate financial total, or tenant-isolation failure.
