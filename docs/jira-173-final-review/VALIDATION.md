# Validation evidence

- Focused Node tests: 67 passed, 0 failed, 0 skipped. Includes list, calendar, detail, operation, financial authorization, payment recovery and the PGlite SQL fixture.
- Root and mobile TypeScript: passed with `--noEmit --incremental false`.
- Focused ESLint: 0 errors, 0 warnings in changed files. ESLint emits its repository configuration deprecation notice.
- PGlite fixture executes the repository's canonical ledger, aggregate trigger and legacy confirmation functions against a disposable schema. It checks paid/balance amounts, replay identity, conflicting fee rejection and cross-tenant rejection.
- Native PostgreSQL 17 could not initialize due to host shared-memory exhaustion. The optional `scripts/test-jira173-deposit-postgres.sh` uses a disposable Unix socket cluster on a suitable host. No native concurrency test passed.
- EAS production iOS fingerprint generation and independently inspected Build 11 runtime/fingerprint both equal `4554768ed8197fe4ca26bbd52975a321e85a274d`.
- Screenshots were rendered in headless Chrome using the actual mobile components and illustrative fixtures with React Native browser adapters. No native device acceptance was performed.
