# Jira 127 Phase 2 exit assessment

**P0 · Core authorization conditional · Phase 3 local presentation GO with owner approval · Production NO-GO**

Candidate `90fbba6fbe9caecdf921756f28442b4b00288027` on
`codex/jira127-phase2-authorization`. This is a source and retained-evidence
assessment. No SQL, migrations, tests, production access or financial actions
were executed for this assessment. No application or database changes were made.

## Core authorization assessment

The tenant-scoped manager grant, default-off behavior, revocation, separate
administrative capabilities, independent cash/check permission and selected
web/native guards have substantial local evidence. Phase 2F retained passing
PostgreSQL, PostgREST, migration rehearsal and lock tests. Phase 2G retained
175/177 focused tests, two baseline failures and zero new TypeScript diagnostics.
These results establish the tested paths only.

**Core Phase 2 cannot be certified complete yet.** Source review identifies
authorization boundaries requiring narrow correction and targeted validation.

| Finding | Classification | Evidence and required disposition |
| --- | --- | --- |
| Manage-booking bearer links | Material #127 authorization defect | `manageBookingLink` permits managers through `canManageCustomers` and returns a bearer token. The public manage page resolves that token with the privileged client and displays booking totals and balances. An ungranted manager can therefore obtain financial presentation through the customer link. The existing `staff manage booking tokens` policy also permits manager row operations; the candidate does not restrict this table. Confirm effective grants and test token issuance, copy, read and mutation with ungranted managers. Separate operational link delivery from access to financial content and restrict direct token writes. Preserve legitimate customer links and authorized payment requests. |
| Legacy booked-item swap | Material #127 boundary defect | The candidate rewrites `swap_booking_rental_item` to ordinary financial authority while leaving authenticated execution on a security-definer function. Its historical body changes item identity and reservations under resource locks, without the shared booking financial lock, revision-bound acceptance or financial adjustment evidence. The job action still calls it. Direct RPC execution can bypass the new direct-write trigger through the definer context. Restrict or route this entry point through the approved amendment contract and test both direct RPC and job action. Inventory locks alone do not establish financial revision consistency. |
| Audit and remaining definer surfaces | Verification gap | Check effective grants for financial audit/event tables, token and other exposed definer RPCs against the sanitized catalog. The candidate grants ordinary access policies on `booking_change_audit` and document event tables. Verify append-only protection and tenant scoping with effective privileges before certification. No deployed exposure was observed or asserted. |

The first two findings are source-level paths. The token table's direct
write exposure depends on effective database grants. The swap function's
published execution grant and body are present in repository definitions.
The retained tests did not cover these paths. Targeted fixes and tests are
needed before calling the authorization fix independently releasable.

## Dependency ownership

| Work | Owner | Phase 2 exit impact |
| --- | --- | --- |
| Financial grants, role checks, token access, direct RPC restrictions and audit integrity | #127 | Core security gate |
| Existing booked-item swap compatibility after restricting bypass | #39/#136 with #127 | Security restriction belongs to #127; replacement workflow belongs to amendment owners |
| Smart Upsell customer proposal, deposit and checkout reconciliation | #136 with #39 and payment owners | Feature compatibility gate, separate from core grant logic |
| Delivery-address financial revision and linked job/location synchronization | #136 with #39 | Feature compatibility gate |
| Historical paid hold inventory and disposition | Matthew and authorized financial operations | Separate historical reconciliation; no automated action |
| Operational payment presentation | #127 Phase 3 | Local presentation work can be isolated |
| Production catalog, rollout and device acceptance | Release owners and Muse | Separate release gates |

## Required amendment contracts

### Smart Upsell

The public offer page and price calculation exist. Checkout readiness and
automated SMS are disabled by the Phase 2F revision policy even when legacy
flags are set. Production activation is unknown. The Phase 2G assessment
compares terms and availability without authorizing a payment.

The existing preserved-package commit requires owner/admin authority and
staff-recorded acceptance. It cannot represent a customer-approved Smart
Upsell discount and incremental deposit checkout. #136/#39 should provide
an authorized server-derived offer proposal with immutable offer, tenant,
booking, customer, price, tax and inventory evidence. Bind customer
acceptance to the displayed revision and fingerprint. Reserve inventory
under the shared lock, establish an idempotent checkout claim and use the
existing trusted payment ledger and provider event processing. On successful
payment, revalidate the revision and amount under the shared lock and commit
once. Handle expiry, duplicate events, stale quotes and paid-but-unapplied
recovery explicitly. Clear or renew balance consent when the obligation
changes. Preserve existing price, discount and availability rules. Separate
refund and provider administration remain restricted.

### Delivery address

The existing resolver verifies addresses and delivery quotes. The current
operational save covers only unlinked, confirmed, tax-disabled bookings
with unchanged fees and no active authorization. The #39 lifecycle accepts
an address proposal shape but has no executable address financial commit.

#136/#39 should derive the delivery fee and full tax treatment for the
verified destination, including automatic tax evidence and accepted
historical pricing. Bind the proposed address and financial delta to the
booking revision and customer acceptance. Commit address, tax, totals,
balance, audit, invoice reconciliation and linked job/location changes
under the shared lock and revision check. Preserve prior payment evidence,
route overpayments to separate refund review and require renewed payment
authorization for changed obligations. Handle concurrent checkout, stale
quotes, unavailable service areas and retry without partial updates.

### Legacy paid holds

Preserve `reviewLegacyPaidHold` and its synthetic tests. It classifies
sanitized evidence only. Historical inventory and provider/ledger
reconciliation require separate owner approval. No automatic cancellation,
refund, application or deletion is authorized.

## Phase 3 and release

**Local presentation GO subject to Matthew’s explicit approval.** Work may
use synthetic states for paid, partially paid, balance due, no payment
required and reconciliation required. Keep financial mutations, checkout,
consent and amendment execution disabled. This work does not resolve the
core security findings or authorize production release.

**Production NO-GO.** The authorization candidate includes changes to
shared financial RPCs and a legacy checkout shutdown. A standalone
production deployment would change existing workflows and still expose
the source-level issues above. A safe independently deployable fix would
need a narrowly isolated authorization patch, targeted direct-route/RPC
and token tests, and compatibility evidence showing it preserves existing
financial behavior. That patch is not established by the current candidate.
Coordinate any eventual release with #39/#136 and payment owners. Exact
catalog parity, provider replay/failure evidence, device acceptance,
Matthew’s approval and Muse independent production QA remain required.

## Copy-ready update for existing Jira #136

**Dependency review from Jira #127 Phase 2**

Please track the following amendment contract work with #39 and payment owners.

* Smart Upsell currently has a customer-facing offer and legacy checkout
  implementation. #127 blocks its unversioned financial writes. The existing
  preserved-package commit requires staff-recorded acceptance and cannot
  process a customer-approved offer with its own discount and incremental
  deposit. Provide a server-derived, revision-bound proposal and acceptance,
  inventory reservation, idempotent checkout claim and ledger-backed payment
  reconciliation under the shared booking financial lock. Revalidate amount,
  inventory and revision before a single commit. Cover expiry, duplicate
  webhooks, stale revisions and paid-but-unapplied recovery. Renew balance
  authorization when the obligation changes.
* Delivery-address financial changes need a verified destination, canonical
  delivery quote and full tax calculation for that destination. Bind the
  address, financial evidence and customer approval to the revision. Atomically
  update booking, invoice when permitted, linked job/location and audit under
  the shared lock. Preserve payment evidence, clear or renew consent, and
  route any refund to the separate approval workflow. Cover concurrent
  checkout, stale quotes and rollback on synchronization failure.
* Preserve the existing price and availability rules. Reuse #39 evidence,
  acceptance and commit contracts where possible. Restrict the legacy
  booked-item swap until its revision-bound replacement is available.
* Historical paid holds require separately approved reconciliation. #127
  retains a read-only classifier. No automatic application, cancellation,
  refund or deletion is authorized.

The #127 team owns correction of the financial authorization and bearer-link
boundaries. These amendment dependencies remain separate from those security
corrections. Phase 3 local presentation may use synthetic states after
Matthew’s approval. Production release remains NO-GO pending security,
compatibility and release acceptance.
