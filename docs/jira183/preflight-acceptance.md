# Pre-release acceptance review

Formal acceptance remains **0/30**. Local implementation statuses are carried from the [acceptance tracker](acceptance-tracker.md). Proposed reviewers and remaining gates below do not constitute acceptance. Real provider delivery and physical device verification were not performed.

| # | Criterion | Local status | Existing evidence | Proposed review / remaining gate |
|---|---|---|---|---|
| 1 | Display specific decline reason | Implemented | Web and native failure views use provider codes; `jira183FailureDelivery.test.ts`. | Muse: verify actual provider reason in web and native. |
| 2 | Persist intent, error and timestamp | Implemented | Phase 2 evidence migration and reconciliation; unavailable provider timestamps remain null. | Muse: inspect redacted provider evidence in sandbox. |
| 3 | Insufficient funds | Implemented | Stripe test-mode hosted lifecycle and PostgreSQL fixture. | Muse: verify insufficient-funds fixture and sandbox evidence. |
| 4 | Expired card | Implemented | Stripe test-mode classification and classifier tests. | Muse: verify expired-card sandbox classification. |
| 5 | Other definitive failures | Implemented | Classifier tests preserve generic declines without inventing a reason. | Muse: verify generic decline has no invented reason. |
| 6 | Reconcile payment, attempt and operation | Implemented | Phase 2 reconciliation and disposable PostgreSQL tests. | Muse: inspect transaction and retry evidence. |
| 7 | Release safe locks | Implemented | Verified connected-account intent retirement and claim tests. | Muse: verify retired intent and released claim. |
| 8 | Preserve uncertain locks | Implemented | Timeout, processing and authentication regression tests. | Muse: verify unknown and authentication states stay protected. |
| 9 | Original links recover completed balances | Implemented | Hosted sandbox lifecycle and booking browser fixture. | Matthew: open the original synthetic link on a completed job. |
| 10 | Pay after decline | Implemented | Hosted sandbox payment and signed local webhook replay. | Matthew: complete an approved sandbox recovery. |
| 11 | Different payment method | Implemented | Hosted test card recovery. Saved-method provider acceptance remains separate. | Matthew: select a different method in the sandbox. |
| 12 | Collect current balance | Implemented | PostgreSQL stale amount and amendment races. | Muse: verify amendment race and authoritative amount. |
| 13 | Clear obsolete scheduled messaging | Implemented | Booking recovery browser and balance tests. | Matthew: inspect recovered booking messaging. |
| 14 | Prevent concurrent collection | Implemented | PostgreSQL shared claim and webhook race tests. | Muse: review concurrent claim and replay evidence. |
| 15 | Synchronize financial records | Implemented | Canonical payment, invoice, job projection and tax replay fixtures. | Muse: review ledger, invoice, tax and projection evidence. |
| 16 | Immediate authorized admin push | Implemented | Transactional incident, Expo sender and request fast path; stubbed provider and role checks. Real device gate remains. | Matthew: approve a specific device and observe real Expo delivery. |
| 17 | Deep link to affected booking | Implemented | Validated booking target parser and existing native navigation. Device cold-start gate remains. | Matthew: verify foreground, background and cold-start navigation. |
| 18 | Eligible automatic recovery SMS | Implemented | Existing Twilio adapter, durable worker and secure additional Manage Booking link. Stubbed delivery only. | Matthew: approve exact test phone and observe actual SMS receipt. |
| 19 | Consent and opt-out | Implemented | Marketing evidence resolver tests and integrated worker suppression fixture. | Muse: verify zero submissions without explicit marketing consent or with opt-out. |
| 20 | No sensitive decline details in SMS | Implemented | Exact recovery template test excludes provider details. | Muse: inspect exact SMS text without sensitive decline details. |
| 21 | Deduplicate push and SMS | Implemented | Unique incident/installation and incident/SMS indexes, concurrent claim and worker replay tests. | Muse: verify concurrency and replay with stubbed providers. Matthew: confirm approved delivery once. |
| 22 | Authorized failure dashboard | Implemented | Web view and native API/screen, tenant and role tests. | Matthew: verify dashboard and role visibility on devices. |
| 23 | Resolve active alerts | Implemented | Canonical payment replay resolves incidents in PostgreSQL. | Muse: verify authoritative resolution. Matthew: inspect refreshed views. |
| 24 | Preserve timeline | Implemented | Incident, delivery outcomes and resolution timestamps in web history. Provider delivery receipts remain a separate verification gate. | Muse: review durable outcomes and timestamps. Provider receipt verification remains open. |
| 25 | Original regression safeguards | Partial | Synthetic Job 139 and sandbox hosted lifecycle pass. Network code 51 is synthetic when not returned by Stripe. | Muse: review synthetic Job 139 evidence. Network code 51 is synthetic unless returned by Stripe. |
| 26 | Sync job payment status | Implemented | Canonical projection and payment replay tests. | Muse: verify canonical job projection after payment. |
| 27 | Paid on web and native | Partial | Browser, native HTTP and TypeScript pass. Native device acceptance remains. | Matthew: verify web and physical iOS/Android Paid state. |
| 28 | Clear outstanding warnings | Implemented | Paid projection and active incident resolution tests. | Matthew: verify warning removal after recovery. |
| 29 | Preserve historical failures | Implemented | Failed attempts retained, excluded from collected ledger and active balances. | Muse: confirm failed attempts remain historical and excluded from active balances. |
| 30 | Entire lifecycle without duplicates | Partial | Stripe sandbox financial lifecycle and integrated stubbed notification worker pass separately. Real device delivery and production acceptance remain. | Matthew and Muse: review full sandbox lifecycle and separately approved provider/device evidence. |
