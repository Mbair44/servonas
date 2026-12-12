# Recovery guidance

`combined.sql` is one transaction. If any statement fails before `COMMIT`, PostgreSQL rolls back both migrations. Stop, retain the exact error and read-only preflight results, and do not retry after editing the SQL ad hoc.

After a successful commit, keep the Release 2 gates disabled if postflight fails. Collect read-only catalog definitions and prepare a reviewed forward correction. If urgent isolation is needed, a separately reviewed transaction may revoke `EXECUTE` on the two new functions from `service_role`; regrant only after a corrected definition is reviewed. Do not delete booking or amendment evidence and do not apply a destructive down migration: the functions may already have been used after activation.
