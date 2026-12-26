# Jira #127 targeted Phase 2 and Phase 3 candidate

Base candidate `90fbba6fbe9caecdf921756f28442b4b00288027`. Local development only. Matthew approved parallel Phase 2 correction and Phase 3 presentation. Phase 4 remains NO-GO pending owner review.

## Phase 2

Staff manage-link issuance, rotation, copying, revocation, deposit requests and balance follow-ups now require fresh ordinary financial authority. The job page hides customer links and message previews from ungranted staff. The candidate restricts direct token table privileges, including column grants, and restricts access to sensitive job communications and customer history containing bearer links. Customer token resolution and authorized server issuance remain available.

The legacy booked-item swap RPC is retired for API roles and the job editor rejects replacements before saving any job changes. Ordinary edits and rescheduling retain their existing path. A replacement requires a supported revision-bound #39/#136 proposal and commit. The legacy editor cannot complete that replacement until the amendment owners provide the contract.

## Phase 3

Web technician job and rental-operation pages and the native job and rental-operation screens use the same four indicators. The server's v2 projection requires reconciled payment evidence before confirmation, checks conflicting and missing balances, handles refunds and failed attempts, and distinguishes zero totals. A missing or denied projection fails closed. Existing timing and collection authorization remain server controlled. Native operational responses omit ordinary financial states and expose collection amount and methods only when explicitly authorized. Financial details remain available through the authorized financial views.

The existing mobile response schemas accept optional operational fields. Legacy job responses retain their original opt-in projection behavior. Native presentation was verified with synthetic contract tests, without device builds or device testing.

## Validation

* Focused regression selection in `tests` and shared tests, including Smart Upsell and native operation checks, passed 174 of 176. The two failures are the previously recorded Smart Upsell deposit calculation and source assertion baseline failures. The selection differs from the earlier 177-test run.
* TypeScript reported 35 baseline and 35 candidate diagnostics, with zero new normalized diagnostics. Baseline includes unavailable local dependencies.
* Disposable PostgreSQL passed authorization, token and swap privilege checks, payment state fixtures, amendment boundaries, concurrent permission revocation and shared financial lock contention.
* Disposable PostgREST passed nonzero exposure, nested query, grant, revocation and tenant isolation checks.
* Full disposable native schema and integration rehearsal passed.
* Synthetic payment fixtures cover paid, unpaid, partial, failed automatic payment, zero, missing evidence and balance, conflicting balances, refund, completed outstanding and the Job #150 analogue. Collection permission and revocation are covered by the existing SQL fixtures. Delivery and pickup share the tested indicator projection. Physical iOS and Android acceptance remains outstanding.

## Dependencies and release gates

#136 with #39 owns revision-bound item replacements, Smart Upsell checkout and financial delivery-address amendments. Contracts must bind tenant, booking and expected revision, lock financial operations, preserve availability, tax and accepted terms, require customer approval and renewed payment authorization where applicable, and reconcile invoice and booking changes atomically. The restricted legacy swap stays disabled until a supported replacement exists.

Historical paid holds remain read-only classified. Any historical production reconciliation requires separate owner approval. No historical record was changed.

Security review must verify effective grants and restrictive communication policies against the release catalog, audit/event immutability, tenant boundaries and revocation in the intended environment. The local tests do not certify production. Muse independent production acceptance remains mandatory before closure. Coordinated release with #39/#136, device acceptance, and owner approval remain outstanding.

**Phase 4 NO-GO. Production NO-GO.** No production access, deployment, real payment or customer communication was performed.
