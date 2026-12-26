# Financial integrity PR readiness

## Decisions

| Gate | Recommendation | Conditions |
|---|---|---|
| P0 draft review | GO for draft review only | Matthew must authorize publication. No publication was performed. |
| P0 merge | NO-GO | Run full CI on the exact split candidate, resolve or explicitly disposition remaining failures and obtain independent review of financial and authorization contracts. |
| P0 deployment | NO-GO | Separate release authorization, target catalog and migration equivalence, rehearsed rollout and rollback, and approved rollout settings required. |
| #136 stacked draft | GO for explicitly incomplete draft review only | Publish only with Matthew's approval, based on the P0 branch. Advanced invoice, refund and custody execution remain gated. |
| Jira acceptance and closure | NO-GO for all three | Local evidence does not confer production acceptance. Muse and Matthew must complete their respective acceptance and closure gates. |

The P0 branch contains the shared financial foundation, #127, #183 and critical #136 revision contracts. The follow-up contains the optional native editor, reminder drafts, updated-confirmation outbox and advanced review guidance. Both are local candidates. No PR was opened or changed. Draft #1246 should be superseded by the coordinated P0 draft after owner approval because the latter includes its recovery dependencies. Leave #1246 untouched until that decision.

## Six CI failures

The original six failures reproduced on unchanged verified main and the earlier candidate in the retained focused logs. The revised assertions passed locally. This is focused evidence, and full CI on the final split trees remains required.

| Exact test | Root cause on unchanged main | Impact and candidate disposition | Merge requirement |
|---|---|---|---|
| checkout presents the authoritative amount on a single payment action | Assertion searched the page for an inline label now owned by CheckoutOrderPanel and using the displayed due amount. | No observed candidate regression. Test now checks the panel's authoritative deposit and disabled state, and the page's submitted accepted amount. | Retain the updated test and run checkout CI. |
| critical booking release gate covers manual, public, and mobile paths | Manual booking now calls the confirmation-origin wrapper, which delegates to the unpaid booking RPC. The source assertion expected the direct call. | No observed candidate regression. Test checks the wrapper, its service-only grant and its downstream unpaid path. | Retain the wrapper and run booking gates. |
| manage booking link controls retain a newly generated URL only in page memory | Test expected obsolete visible wording after link rotation. | No observed candidate regression. Test now checks in-memory state, absence of browser storage and authorized explicit rotation with scoped revocation. | Retain authorization and token lifecycle coverage. |
| checkout applies tenant payment policy before any reservation mutation and preserves recovery paths | Webhook source removed whitespace in the pending-payment status filter. | No behavioral change identified. Whitespace-tolerant assertion retains the status filter and the other policy, tenant and replay checks. | Retain the status and policy checks. |
| discounted Smart Upsell deposit and balance reconcile exactly | Fixture included tax in the partial deposit, while the canonical booking calculator excludes tax for partial deposits. | Material pricing discrepancy in the test expectation. The revised fixture compares against the canonical calculator: 4,625 cents deposit and 5,385 cents remaining. No pricing formula was changed. | Confirm existing pricing policy with Matthew before enabling new checkout. Preserve saved offers. |
| staged amendment deposit calculation remains deterministic | Source assertion expected an older expression including tax. | Legacy stage execution is disabled. The revised test calls the calculation for partial, full and already-covered cases. | Retain the guard and the behavior tests. |

Additional P0 review corrected request-derived Smart Upsell redirect origins, bound customer selection to displayed amounts, and rejects unsupported delivery fees and ambiguous or inclusive tax before checkout. Existing offers with missing tax evidence require business review. No live checkout was performed.

## P0 PR description

Title: Financial authorization, payment recovery and revision-bound safeguards

Scope includes #127 financial access and assigned cash/check collection, #183 verified recovery and notification controls, and the #136 financial revision, delivery and Smart Upsell contracts needed for safe integration. Preserve tenant checks, revocation, shared locks, ledger reconciliation, bearer-link safeguards and existing payment consent. Review the migration inventory and local synthetic evidence. No automatic historical reconciliation or new delivery policy is included.

Review gates include exact-tree CI, independent financial/security review and the target catalog comparison. Keep rollout flags disabled until separately authorized. No production data, external delivery or real payment was used.

## Stacked #136 PR description

Title: Booking amendment editor and optional customer confirmations

Base this PR on the P0 candidate. Adds native editing, disabled reminder drafts, revision-specific optional confirmation requests, an explicitly gated email worker and invoice/custody review guidance. The worker suppresses stale, changed-customer and unreconciled price evidence. The outbox is private and deduplicated per committed revision. Delivery defaults off. Advanced issued-invoice execution, refund dispatch and post-dispatch/partial-return changes remain unsupported and must remain blocked. Physical acceptance and remaining package functionality are open.

## Migration and rollback

Apply the seven P0 migrations in the order in [the inventory](migration-sequence.md), then the follow-up migration `20261226175746_jira136_updated_confirmation_outbox.sql`. The existing 555-file rehearsal remains evidence for the original chain. A fresh 556-file normalized rehearsal passed, including the new migration and opt-in/replay fixture. The original schema copy also passed the new migration and authorization checks. Do not rerun the deployed 20261223190034 migration or change production history without separate authorization.

Disable new entry points and confirmation delivery first if rollback is needed. Keep committed ledger, revisions, outbox and audit evidence intact. Resolve uncertain deliveries manually. Use reviewed forward fixes for schema or financial defects. Do not reverse payments or refund automatically.

## Acceptance checklist

Matthew
- Review manager grant/revocation and assigned partial/full cash/check collection in synthetic workspaces.
- Review revised totals, taxes, stale authorization rejection and Smart Upsell price consent.
- Review delivery-address changes, optional confirmation wording and disabled reminder schedules.
- Review invoice, refund and custody restrictions, and decide remaining policies before enabling unsupported paths.

Muse
- Independently check tenant isolation, direct API/RPC denial, revocation and financial redaction.
- Exercise concurrent card, cash and amendment operations, stale revisions and webhook replay.
- Verify notification consent, deduplication, uncertain delivery and physical device receipt in an authorized environment.
- Compare the target catalog and independently record each ticket's acceptance. Keep #183 at 0/30 until formal acceptance.

The replacement preview now assesses overpayment after combining removal and addition. It still rejects a final overpayment requiring financial review. Synthetic arithmetic tests cover a replacement whose intermediate removal would otherwise incorrectly trigger the overpayment guard.

Final local focused results are 33/33 on the exact P0 tree and 41/41 on the coordinated tree. The fresh 556-file PostgreSQL rehearsal passed. Full CI on the exact split trees remains open. The historical 555-file and PostgREST evidence is retained.

## Published draft validation

Draft #1251 targets current main including the read-only diagnostics from #1250. Draft #1252 is stacked on #1251. The original local candidates remain preserved. Both branches disable Vercel Git deployments in repository configuration.

The first split CI run exposed a missing native test dependency mock, test lint errors, a stale seven-failure gate assumption, and an unavailable PostgreSQL 17 package. The fixture and gate were corrected and the split workflow now installs PostgreSQL from PGDG and compares complete test results against current main. The comparison rejects new failures, lost passing coverage, and incomplete runs. Existing failures still require materiality review.

Legacy workflow failures also included unnormalized historical migration chains, a Christmas pricing fixture, and browser checkout assertions. These require comparison with the unchanged main environment before any waiver. The normalized local rehearsal is retained as separate evidence. Merge and deployment remain NO-GO while material failures or unreviewed comparisons remain.
