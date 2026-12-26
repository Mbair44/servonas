# Focused acceptance matrix

Formal acceptance remains **0/30**. Automated evidence is local unless marked prior. Owner checks and Muse production verification are proposed gates. Production verification is read-only after separately authorized release, using existing evidence. No real payment or communication is authorized by this matrix.

| # | Criterion | Automated evidence | Owner testing | Muse production verification |
|---|---|---|---|---|
| 1 | Display specific decline reason | Outcome unit + delivery unit; UI source review | Review displayed reason | Verify provider reason mapping |
| 2 | Persist intent, error and timestamp | Outcome unit + PG evidence | — | Verify stored provider evidence |
| 3 | Insufficient funds | Outcome unit + PG + prior Stripe sandbox | Review decline wording | Verify authoritative decline evidence |
| 4 | Expired card | Outcome unit; synthetic expired card | — | Verify expired-card classification |
| 5 | Other definitive failures | Outcome unit; generic decline | Review generic reason | Verify no invented reason |
| 6 | Reconcile payment, attempt and operation | PG reconciliation + HTTP retry | — | Verify record/attempt/operation consistency |
| 7 | Release safe locks | Outcome unit + PG lock claims | — | Verify retired intent and lock evidence |
| 8 | Preserve uncertain locks | Outcome unit + PG uncertainty | — | Verify uncertain outcomes stay protected |
| 9 | Original links recover completed balances | PG recovery + prior hosted sandbox | Open original link on completed job | Verify completed-job eligibility |
| 10 | Pay after decline | Prior hosted sandbox + HTTP | Complete approved sandbox recovery | Verify reconciled provider payment |
| 11 | Different payment method | Prior hosted sandbox + recovery balance unit | Select alternate method | Verify one-time authorization boundaries |
| 12 | Collect current balance | Recovery balance unit + PG amendment race | Review displayed balance | Verify current obligation and race safeguards |
| 13 | Clear obsolete scheduled messaging | Recovery balance unit + prior browser fixture | Inspect stale messaging | Verify scheduled fields clear appropriately |
| 14 | Prevent concurrent collection | PG concurrent claims + HTTP replay | — | Verify no competing collection |
| 15 | Synchronize financial records | PG projection/invoice/receipt + prior tax replay | Review paid views | Verify ledger, invoice, tax and projection |
| 16 | Immediate authorized admin push | PG worker/role checks with stubbed provider | Observe approved iPhone push | Verify recipient authorization and delivery audit |
| 17 | Deep link to affected booking | Delivery unit + navigation tests, device untested | Check foreground/background/cold start | Verify target tenant and booking |
| 18 | Eligible automatic recovery SMS | Delivery unit + PG stubbed SMS | Observe approved SMS | Verify eligible delivery evidence |
| 19 | Consent and opt-out | Delivery unit + PG suppression | Confirm consent settings | Verify no submission without consent or after opt-out |
| 20 | No sensitive decline details in SMS | Delivery unit exact template | Review SMS wording | Inspect redacted message audit |
| 21 | Deduplicate push and SMS | PG concurrent claims + delivery unit | Observe one delivery per approved channel | Verify one incident and no duplicate submission |
| 22 | Authorized failure dashboard | HTTP native authorization + PG dashboard checks | Inspect authorized dashboard and denied roles | Verify tenant/role denial |
| 23 | Resolve active alerts | PG payment replay and resolution | Inspect alert clearance | Verify authoritative resolution |
| 24 | Preserve timeline | PG incident/history; provider receipt untested | Inspect history | Verify historical timestamps and delivery outcomes |
| 25 | Original regression safeguards | PG synthetic Job 139 + prior hosted sandbox | Review synthetic scenario | Verify approved synthetic scenario evidence only |
| 26 | Sync job payment status | PG job projection and invoice replay | Inspect Paid job | Verify job projection matches ledger |
| 27 | Paid on web and native | HTTP native projection; prior web browser fixture | Test web and iPhone, Android separately | Verify web/API state |
| 28 | Clear outstanding warnings | PG paid projection and incident resolution | Inspect warning clearance | Verify no active warning after payment |
| 29 | Preserve historical failures | PG historical failure and ledger assertions | — | Verify failed history excluded from obligations |
| 30 | Entire lifecycle without duplicates | PG + HTTP + prior hosted sandbox, stubbed delivery only | Review full scenario | Verify complete lifecycle evidence |

## Evidence key

* Outcome, recovery balance, delivery and HTTP refer to the executed `tests/jira183*.test.ts` suite, 18/18 passed. Delivery providers were stubbed.
* PG refers to the executed `scripts/test-jira183-postgres.sh` and `scripts/test-jira183-notifications-postgres.sh`. These use disposable synthetic fixtures.
* Prior Stripe sandbox and browser checks are recorded in [the original tracker](acceptance-tracker.md). Physical device delivery and production verification remain open.
* The targeted schema-subset migration rehearsal passed. Full trigger, RLS policy and data-dependent compatibility are not established.
