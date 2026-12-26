# Phase 2D working authorization tracker

Local evidence only. Historical formal acceptance criteria remain unverified. No production acceptance is marked passed.

| Identity | Navigation | Direct route | API | Database | RPC | Fields | Mutation | Revocation | Tenant isolation |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Owner | Source review | Partial | Partial | Synthetic pass | Partial | Synthetic pass | Partial | Partial | Synthetic pass |
| Admin | Source review | Partial | Partial | Synthetic pass | Partial | Synthetic pass | Partial | Partial | Synthetic pass |
| Manager without grant | Source review | Partial | Partial | Synthetic pass | Selected denials | Synthetic pass | Guard denial | Synthetic pass | Synthetic pass |
| Manager with grant | Source review | Partial | Partial | Synthetic pass | Selected positive | Synthetic pass | Partial | Synthetic pass | Synthetic pass |
| Technician without collection | Partial | Partial | Partial | Partial | Partial | Synthetic pass | Collection denied | Partial | Synthetic pass |
| Technician with collection | Partial | Partial | Partial | Partial | Partial | Synthetic pass | Partial | Partial | Synthetic pass |
| Inactive employee | Partial | Partial | Synthetic denial | Synthetic denial | Partial | Partial | Partial | Synthetic denial | Partial |
| Revoked member | Partial | Partial | Synthetic denial | Synthetic denial | Partial | Partial | Partial | Synthetic denial | Synthetic denial |
| Multiple businesses | Partial | Partial | Synthetic pass | Synthetic pass | Partial | Partial | Partial | Synthetic pass | Synthetic pass |
| Cross-tenant | N/A | Partial | Synthetic denial | Synthetic denial | Selected denials | Synthetic denial | Synthetic denial | N/A | Synthetic denial |

| Surface | Verified locally | Open |
| --- | --- | --- |
| Dashboard and reports | Dashboard handler denial, selected reporting RPCs | Every report/export positive and negative HTTP path |
| Receivables, scheduled payments, reconciliation | Server action guard ordering | Full API and worker outcomes |
| Estimates, invoices, pricing | Guard ordering and selected database writes | Positive application mutations and provider failures |
| Costs, profitability, customer references | Selected nonzero column, view and nested denial | Remaining projections and worker integration |
| Amendments and refunds | Financial snapshot restrictions, fulfillment projection, selected write denials | #39 scope and commit/refund worker integration |
| Stripe, subscription, permissions | Settings guard checks, grant/revoke audit and serialization | Full provider and webhook contracts |
| Assigned jobs, contacts, manifests | Native handler tests with synthetic records | Full persisted workflow and device checks |
| Delivery, setup, pickup, teardown | Assignment and manifest tests, existing #126 regression tests | End-to-end operation sequence |
| Completion and timekeeping | Native completion orchestration and timekeeping route tests | Real worker integration, device acceptance |
| Cash/check | Existing permission and collection safeguards | Full client revocation scenarios |
| Workspace switching | Per-tenant capability and database tests | Device session switching |
| Migration | Disposable replay, preservation, drift rollback | Exact production catalog comparison |
| Muse QA | Pending | Independent employee and manager production QA after approval |

**Decision** Phase 3 NO-GO. See the completion review for exact checks and remaining risks.

## Phase 2E exit review

| Gate | Local result |
| --- | --- |
| Ordinary estimate, invoice and price-book create/edit | Synthetic owner, admin and granted manager pass |
| Ungranted roles and revocation | Synthetic denial before writes |
| Refund and administrative separation | Granted manager denied administration resolver |
| Specialized #39/#136 endpoints | Eight workspace routes deny ordinary manager and employee access before privileged client |
| Automatic billing | Synthetic schedule, disabled rollout, replay, busy claim and cron authorization pass |
| Native operations | Shared server contract tests pass for tested paths, full persisted sequence remains open |
| Direct booking financial writes | Source-level concern remains for ordinary-authorized users; database verification requires authorization |
| TypeScript | 35 baseline, 35 candidate, zero new |
| Focused regressions | 148/150, two known baseline failures |
| Phase 3 | NO-GO pending direct-write boundary correction |

See the [Phase 2E review](jira127-phase2e-completion.md) for evidence, corrective action and later-phase gates.

## Phase 2F update

See [Phase 2F completion](jira127-phase2f-completion.md) for the current evidence.

| Gate | State |
| --- | --- |
| Direct booking and item financial writes | Local synthetic denial passed |
| Operational booking updates | Local notes update passed |
| #39/#136 revision and financial lock | Full disposable rehearsal and contention passed |
| Legacy staging and address adjustment | Blocked pending revision-bound replacement |
| Legacy paid holds | Applied duplicates acknowledged, unapplied holds require reconciliation review |
| Automatic billing and payment processing | Tested local paths passed, provider integration remains open |
| TypeScript | 35 baseline, 35 candidate, zero new |
| Expanded regression | 171/173, two baseline failures |
| Phase 3 | NO-GO pending Matthew’s approval |
| Muse production acceptance | Pending, required before closure |

## Phase 2G update

See [Phase 2G compatibility review](jira127-phase2g-compatibility.md).

| Gate | State |
| --- | --- |
| Smart Upsell saved pricing and availability assessment | Synthetic pass |
| Smart Upsell customer checkout and payment integration | Open, existing commit contract lacks required support |
| Operational address changes | Synthetic pass for unlinked, tax-disabled, unchanged-fee bookings |
| Financial address changes and linked job synchronization | Open, revision-bound contract required |
| Legacy paid holds | Read-only classification and owner approval plan complete |
| PostgreSQL and PostgREST | Phase 2F evidence retained, no migrations run |
| TypeScript | 35 baseline, 35 candidate, zero new |
| Expanded regression | Two known baseline failures remain |
| Historical production reconciliation | Separate owner authorization required |
| Phase 3 | NO-GO |
| Muse production acceptance | Pending |

## Phase 2 / Phase 3 targeted continuation

| Gate | Local result | Remaining dependency |
| --- | --- | --- |
| Manage-link authority | Corrected, fresh financial authorization and restricted token storage | Release catalog and effective policy review |
| Legacy booked-item swap | Legacy entry point restricted; pre-save guard | #39/#136 revision-bound replacement contract |
| Employee payment indicators | Web and native implemented, synthetic projections tested | Device and independent acceptance |
| Payment evidence | Disposable SQL scenarios pass | Production evidence validation remains gated |
| Regression and types | 174/176 focused tests, two baseline failures; zero new TypeScript diagnostics | Baseline failures remain documented |
| Smart Upsell and financial address | Deferred to #136 with #39 | Coordinated release |
| Historical paid holds | Read-only classifier retained | Separate owner approval for reconciliation |
| Phase 4 / production | NO-GO | Matthew approval and release gates, including Muse acceptance |
