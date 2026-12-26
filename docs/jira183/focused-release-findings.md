# Jira #183 focused release findings

Candidate `a8aa4a15`. Formal acceptance remains **0/30**. This investigation made no production changes and sent no communications.

## Release decisions

* **#183 release remains NO-GO** until the outstanding production-equivalent trigger/RLS rehearsal and owner/provider gates are resolved. The targeted DDL rehearsal passed. No full historical replay was restarted.
* **Combined financial release requires #136/#127 review.** The deployed `save_job_addon` and `remove_job_addon` definitions assign to `jobs.total_amount`, which the production catalog marks generated. A local PostgreSQL 17 control reproduced SQLSTATE 428C9. The save function also uses `ON CONFLICT(job_addon_id)` for invoice lines with only a partial unique index; the control reproduced 42P10. These are existing transactional failure paths, not evidence of a duplicate charge. Their scope is job add-on changes, which can change an obligation. Confirm whether those flows are in the release boundary.
* **Authorization policy needs owner review.** Both add-on RPCs are executable by authenticated users and explicitly permit managers through `has_business_role`. That helper checks membership, without checking active employee or banned/deleted user state. `canManageFinancials` excludes managers. The application permits managers through customer management for these actions. This is a policy mismatch to review with #127/#136, including deactivated-member behavior. The current SQL errors may prevent some writes. No unauthorized production access was attempted. #183 notification and dashboard roles use the narrower current-workspace helper.

## Baseline triage

A focused run on unchanged main `3bf0114e` and the candidate ran 64 tests each, with 41 passed and 23 failed on each. All 23 names and normalized first errors matched. Logs are `/private/tmp/jira183-focused-main.log` and `/private/tmp/jira183-focused-candidate.log`. This is stronger evidence for the selected files only. The original per-case list remains in [preflight test triage](preflight-test-triage.md).

* `smartUpsellFinancial`: 4,625 vs 5,005 cents in the deposit assertion. The implementation excludes tax from a partial deposit basis, while the test expects half the tax-inclusive total. The total still balances at 10,010 cents. Confirm the intended deposit policy with #136 before a combined release.
* `serviceJobQuote`: the synthetic automatic-tax fixture lacks a valid tax code. The implementation fails closed with `TAX_CLASSIFICATION_REQUIRED`. This test cannot currently verify provider failure behavior. No zero-tax fallback was observed.
* `directRentalCheckout`: missing `acceptedTermsKey` and `clearCheckoutAgreement` in the extracted VM fixture prevent five tests reaching their assertions. `assistedRentalBookingAction` returns the fixture's generic booking failure. Neither proves a production double charge. Checkout protection for #183 is separately covered by the passing behavioral tests.
* `rentalPaymentPolicy`, `rentalCompletionBilling`, `manageBookingLinkControls` and checkout display/price/tax tests include source-string assertions against changed code. In particular the old webhook duplicate-ack assertion describes superseded behavior. Review actual behavior through the #183 HTTP and PostgreSQL tests. Original links remain valid by design.
* `jira144NativeManifest` has an unexpected workflow-policy dependency in its VM fixture. Mobile booking and setup source assertions do not establish a tenant leak. The #183 authenticated HTTP tests passed owner, manager/technician and cross-tenant checks. #127 should independently validate the affected native routes.
* `jira171*` requires Node's module-mocking flag. With it, the selected eight files ran nine tests with four passing and five failing on workflow-policy/mock dependencies. The dispatch unit passed. End-to-end #171 delivery remains unverified by those tests. #183 stubbed delivery and consent tests passed.
* Remaining #173 dashboard ordering and mobile visibility assertions require #173 review. The original list records each failing case and signature. No baseline failure has been waived.

## Database lint review

The prior full-schema static scan reported 26 errors and 40 warnings. The scan did not record warning details. [The error inventory](preflight-database-triage.md) records all 26. This review inspected current production function and trigger metadata without invoking those functions.

* **Confirmed financial defects** — the two job add-on SQL errors above have independent local PostgreSQL controls. The partial index lacks an inference predicate in the RPC. The generated column assignment also affects the save path. These block acceptance of those add-on flows until the owning ticket resolves them.
* **Shared-trigger false-positive candidates** — tax snapshot, captured inventory, profitability, SMS history, amendment evidence, Google-review tenant links, route endpoints and power profiles branch on `TG_TABLE_NAME`. Their static scans check fields on multiple attached row types. Reviewed branches and relevant columns exist in the catalog. This explains several 42703 findings but does not replace per-table behavioral tests. Tenant predicates are present in the reviewed review/power branches. The financial snapshot and inventory guards remain release checks.
* **Temporary-table findings** — the public/assisted booking, amendment, rental-item, timed rental, and themed-banner functions create the named temporary tables inside the function. Static missing-relation findings can arise before those tables exist. Confirm complete runtime paths with synthetic data. The historical 42702 recruiting finding is outside #183.
* **Trigger interactions** — production jobs also have an all-update activity trigger. A financial projection update writes a generic business activity record, while job status history only changes on lifecycle status change. Booking payment updates can invoke existing payment push and final-tax enqueue triggers. The targeted schema subset did not recreate those triggers, so combined replay and operational side effects require a production-equivalent fixture. Existing isolated behavioral tests passed.
* The 40 warnings have no recorded per-function detail. A future authorized schema-equivalent scan should capture them before release. No broad production lint execution was performed.

## Historical bucket failure

The `storage.buckets` insert at `20260723000300_epic_5_checkpoint_3_job_idempotency.sql:41` is identical on main and candidate. A local PostgreSQL control reproduced the same permission error on both copies when the migration role lacked table grants. The insert succeeded after granting local SELECT/INSERT/UPDATE. Read-only production catalog metadata shows `postgres` has INSERT and UPDATE on `storage.buckets`. This supports a disposable bootstrap permission mismatch. No full main migration replay was run. Control script `/private/tmp/jira183-buckets-control.sh`.

## Targeted migration rehearsal

The local PostgreSQL 17 rehearsal applied all three #183 migrations successfully against a catalog-derived subset of 14 production tables, 423 columns, production unique indexes, internal foreign keys, selected functions and the payment reconciliation trigger. The fixture uses synthetic auth helpers and no production rows. It omits 36 external foreign keys, existing RLS policies and other production triggers. Functions were initially loaded with body checking disabled to accommodate omitted dependencies. New tables had RLS enabled and no authenticated SELECT. The dashboard RPC denied anon and allowed authenticated execution with its internal role check, and the delivery claim RPC denied authenticated execution. This proves targeted DDL compatibility within the subset. It does not prove full-schema runtime compatibility or data-dependent constraints.

Run `bash /private/tmp/jira183-targeted-run.sh` while the generated local fixture `/private/tmp/jira183-targeted-schema.sql` remains available. The script uses a disposable Unix-socket PostgreSQL cluster and removes it on exit. It never connects to production.

## Executed checks

* 18/18 `tests/jira183*.test.ts` passed, including authenticated local HTTP webhook and native projection checks.
* `scripts/test-jira183-postgres.sh` and `scripts/test-jira183-notifications-postgres.sh` passed, including concurrent claims, amendment races, canonical receipt deduplication, invoice projection, stubbed provider replay and consent suppression.
* Both root and mobile TypeScript passed in the preceding preflight.
* No actual push, SMS, production payment, migration or deployment was initiated. See [acceptance matrix](focused-acceptance-matrix.md) and [device preparation](focused-device-preparation.md).
