# Local validation evidence

The PostgREST test requires an already prepared, disposable full-schema PostgreSQL database on loopback. Do not point it at a shared or production database. The fixture intentionally commits synthetic identities and modifies the local auth stubs. It requires the explicit psql variable `servonas_disposable` and rejects non-loopback connections.

1. Seed `tests/fixtures/jira127-postgrest-coordinated.sql` on the disposable copy.
2. Configure local PostgREST 16.8 with the synthetic JWT secret in `scripts/test-jira127-postgrest-coordinated.py`, the local authenticator role and the public schema. Bind the API to loopback.
3. Supply the synthetic manager and collector employee IDs through `JIRA127_TEST_MANAGER_EMPLOYEE_ID` and `JIRA127_TEST_COLLECTOR_EMPLOYEE_ID`. Run the Python script with the loopback port.
4. Run `tests/fixtures/jira127-postgrest-verify.sql` with `servonas_disposable=1` to verify final attribution and reconciliation. The recovery fixture `tests/fixtures/jira183-coordinated-recovery.sql` runs before settlement and rolls back all changes.

The test used the prior full-schema rehearsal copy and compiled only the reviewed candidate function definitions in that copy. It did not execute migration files or alter migration history. Recreate the disposable copy for each complete HTTP run. Stop the local servers after testing.

The focused TypeScript command uses the existing local tsx loader with the #127, #136, #183, booking management and operational indicator tests. The full typecheck and focused CI comparison remain subject to the limitations recorded in the engineering report.
