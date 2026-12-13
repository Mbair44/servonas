# Issue #101 baseline-aware CI policy

## Main inventory

The authoritative `origin/main` baseline is `52f02d23d27a49eb529a84bfeb62dbd2fbb2363b`.
Using Node 24.22.3, pnpm 10.28.2, frozen dependencies, and the complete test
corpus, it produced 2,168 tests: 2,085 passed, 73 failed, and 10 skipped.

The exact failure identities are generated in CI by
`scripts/run-baseline-aware-tests.mjs` as `{file, fullName, status}` records and
published as the `issue-101-test-results` artifact. This avoids using unstable
line numbers, summary counts, or display-only names.

## Approval rules

- `ci/issue-101-baseline.json` currently approves **zero** failures.
- Every existing failure remains blocking until its exact file path and full
  test name are individually reviewed.
- A baseline entry must be classified `noncritical-reviewed`, and the manifest
  must contain explicit approval metadata.
- Financial, booking, inventory, authorization, RLS, consent, webhook,
  security, and tenant-isolation failures cannot be approved as noncritical.
- Corrected failures are removed from the baseline rather than retained as
  historical exceptions.

## Comparator behavior

The comparator blocks on:

- new test identities or new failures;
- missing tests or changed statuses;
- unexpected skips;
- critical tests not passing;
- malformed, incomplete, or crashed test execution;
- unapproved baseline additions.

Raw test output, structured results, infrastructure diagnostics, and the
comparison result are uploaded by GitHub Actions. The runner's exit status is
preserved in the structured result; assertion failures are evaluated against
the reviewed baseline, while infrastructure failures remain blocking.

## Deferred noncritical work

Marketing/reporting attribution assertions, source-format contracts, and
fixture/module drift remain deferred under #101. They are visible in every CI
artifact and are not blanket-ignored by this policy.
