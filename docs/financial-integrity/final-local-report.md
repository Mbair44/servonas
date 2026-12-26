# Coordinated financial integrity local handoff

## Decision

PR publication NO-GO pending the gates below and Matthew's explicit approval. Production release remains NO-GO. No Jira is closed. The coordinated branch preserves the owner-provided candidate and all prior evidence. No production systems, historical records, real payments, communications or deployments were used.

## Changes since ce5b1369

* #127 retains live permission checks, restricted financial fields, independent assigned collection, attribution and revocation. The new local HTTP rehearsal exercised direct field denial, tenant isolation, same-token revocation, duplicate collection and overcollection.
* #136 adds a service-only, token-bound financial delivery amendment for supported manual-tax quotes. It rechecks the booking revision, ledger, invoice, custody and active payment operations under the shared lock, preserves customer evidence and clears obsolete authorization. Unlinked financially unchanged address changes retain their existing operational path.
* Smart Upsell uses the existing package amendment planner and shared revision commit. A verified Stripe webhook supplies provider evidence to an atomic finalize function. A stale paid checkout is left for reconciliation. The offer remains default-off behind JIRA136_SMART_UPSELL_REVISION_ENABLED and the business setting. A return page distinguishes pending reconciliation from a committed update. Business notices have a durable dedupe key. Existing business email delivery remains subject to its delivery gate.
* Native iOS and Android share an owner/admin amendment screen and authenticated API using the existing preview, acceptance and commit contracts. The editor is default-off behind JIRA136_NATIVE_EDITOR_ENABLED and the tenant package gates. The native link also requires EXPO_PUBLIC_JIRA136_NATIVE_EDITOR_ENABLED.
* #183 retains the existing recovery and notification implementation. The amended-balance recovery fixture passed on the fresh final schema. No new payment retry, SMS consent or reminder schedule was activated.

## Limits and open implementation

The supported amendment contracts still reject issued or paid invoices, ambiguous or automatic tax, refunds, promotions, setup changes, powered equipment and post-dispatch custody. Full package content editing, advanced repricing and custody require additional implementation and acceptance. These are material #136 gaps, not accepted functionality. Do not enable those paths or describe #136 as complete. Historical paid holds remain read-only and require separate owner approval for reconciliation.

Customer updated-confirmation delivery and full authenticated web/native acceptance remain open. Reminder drafts remain disabled and the worker has no activated schedule. A production catalog comparison, independent review and physical device acceptance remain release gates. The exact original reminder schedule and any delivery restriction require Matthew's decision.

## Local evidence

* Fresh PostgreSQL 17 rehearsal applied 555 normalized historical and candidate migration files, passed catalog checks, two delivery invoice variants and Smart Upsell settlement, replay, stale revision, wrong-account and durable-notification assertions. Supabase interfaces are disposable stubs and historical duplicate versions are normalized only in the harness.
* Additional disposable full-schema amendment, draft invoice and standalone removal fixtures passed.
* Loopback PostgREST 16.8 passed the coordinated #127 redaction, tenant, grant/revocation, collection replay, overcollection and ledger attribution checks on the final migrated schema.
* Focused TypeScript financial and permission tests passed 31/31. The prior 123/123 regression result is retained for the earlier candidate. It is not a fresh full-suite result.
* Root TypeScript produced the same 34 diagnostic lines as the verified baseline, including missing sharp and pglite. Native TypeScript reports the existing missing expo-clipboard declaration. Both commands exit nonzero.
* Focused CI comparison passed 10/16, with the same six failures as the previously checked main baseline. See the dispositions below. Full CI is not green and no failure is waived.

| Baseline failure | Disposition |
|---|---|
| Checkout single authoritative action | Existing assertion mismatch on main. Review checkout behavior before release. |
| Critical booking release gate | Existing gate coverage assertion mismatch. Review manual, public and mobile coverage. |
| Manage Booking link memory | Existing control assertion mismatch. Verify bearer-link handling independently. |
| Checkout tenant payment policy | Existing source assertion mismatch. Verify policy precedes mutations. |
| Smart Upsell deposit and balance | Material basis disagreement. Current code excludes tax for a partial deposit, producing 4625 rather than 5005 cents in the fixture. Preserve existing offer amounts and obtain a pricing disposition before rollout. |
| Staged amendment deposit calculation | Existing source assertion expects an older calculation form. Review the intended tax basis with the preceding finding. |

## Ordered release candidates

Prepare the shared financial safeguards, #127, #183 and critical #136 backend together as the first P0 candidate. This includes the schema dependencies and compatible clients. The second stacked #136 candidate adds the independent native editor and reminder draft presentation. Keep the inert reminder schema in the first migration sequence to preserve version order. This split is for review and still requires independent testing of both trees. Do not publish or alter draft PR #1246 without approval.

Release only after verified catalog equivalence, effective permission and concurrency checks, CI disposition and independent QA. Disable new entry points if rollback is required. Preserve all financial records and use reviewed forward fixes for committed changes. No automatic refunds, payment reversals or historical reconciliation.

## Matthew acceptance

1. Verify manager grant and revocation in the same session, workspace isolation and technician assignment.
2. Exercise synthetic cash/check partial and full collection, duplicates and concurrent card activity, with audit attribution.
3. Review amendment price, tax, deposit, revised balance and revoked authorization on synthetic Booking #182.
4. Review Smart Upsell selection, pending/confirmed return, cancellation and stale revision handling.
5. Review delivery address operational and financial paths, including explicit customer acceptance.
6. Review synthetic Job #139 recovery and Job #150 indicator evidence. Confirm an outstanding authorization is never labeled failed or paid.
7. Review authorized web/native editor behavior on physical devices and notification privacy.
8. Decide deposit tax basis, reminder schedule and any future delivery restrictions separately.

## Muse independent QA

1. Compare the target catalog, migration history, grants, policies and trigger signatures with the rehearsed inventory.
2. Verify cross-tenant, inactive identity, permission revocation, bearer-link and direct API denial.
3. Reproduce concurrent amendment/card/collection, replay, stale authorization and reconciliation using synthetic data.
4. Verify signed webhook uncertainty, recovery, notification dedupe and consent controls.
5. Verify mobile navigation and receipt on physical devices in an authorized environment.
6. Independently accept the individual trackers. #183 remains 0/30 formal acceptance until the required manual and production checks occur.

## Individual status

#127 has local Phase 4 evidence, with release readiness and independent acceptance open. #136 remains in progress with the gaps above and all 34 original scenarios retained. #183 retains its 30 original criteria with formal acceptance 0/30. Closure requires Matthew's authorization and Muse acceptance.

## Final draft review checkpoint
See [PR readiness](pr-readiness.md) for separate publication, merge and deployment recommendations, exact CI dispositions, PR descriptions and acceptance checklists. The P0 checkout now binds displayed prices and uses the configured origin. Unsupported tax or delivery quotes fail closed. The stacked follow-up adds optional confirmation requests with a default-off worker and review guidance for advanced invoice and custody cases.

The prior 555-file migration rehearsal and PostgREST evidence remain preserved. The additional migration and synthetic opt-in/replay fixture passed on a disposable copy and in a fresh 556-file normalized rehearsal. Focused CI now passes 16/16 after test corrections. Root TypeScript still has the same 34 baseline diagnostic lines and native TypeScript still lacks expo-clipboard. The final exact P0 tree passed 33/33 focused tests and the coordinated tree passed 41/41, including combined replacement financial consequences. Full final split-tree CI remains open. No production action or PR publication occurred.
