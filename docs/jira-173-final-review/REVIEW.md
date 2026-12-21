# Jira #173 — Phase 5 final acceptance review

## Recommendation

**NO-GO for PR publication or release.** The local correction is ready for review. The recorded Stripe fee discrepancy needs a separately approved reconciliation and the targeted booking repair needs approval. Physical iPhone acceptance remains open. No production changes, publication or deployment were performed.

Baseline is GitHub main `ec05dcdba199e091b0ec261f6c46d19beb8a571f` (PR #1213), including #1212. The final candidate SHA and file list are in the package manifest. The local branch is `codex/jira173-final-acceptance-local`.

## Confirmed payment finding

For Copper State Bounce booking #185 / job #156, Stripe Connect shows a successful $105.60 charge against a $211.19 booking. The canonical ledger contains one succeeded deposit for the matching connected account, checkout and payment intent. Three checkout attempts exist, one active matching the successful session and two retired. Booking agreement was accepted, the booking remained pending_payment, the job scheduled/unpaid, and no rental operations existed. Recorded balance is $105.59 and reconciliation was clear.

Production webhook logs show the first verification failed with 409, then a retry failed with PostgreSQL 22023, “Conflicting Stripe payment replay.” The succeeded-payment trigger advances the booking paid amount before the old webhook checks the remaining deposit. Consequently the old check sees zero remaining and rejects the already-recorded successful deposit. The booking never reaches canonical confirmation, so the booking-status trigger never creates rental operations. The existing-job helper returns the existing job without synchronizing its payment status.

The ledger stored zero processing fee and $105.60 net. Stripe showed $3.36 processing fee and $102.24 net. The strict replay function compares fee and net values and rejects conflicts. The precise input that differed on the logged retry was not recorded, so the fee mismatch is a supported explanation, not a proven field-level trace. **Separate P0 financial reconciliation blocker**. No ledger row was edited. Checkout attempt retirement and resend behavior were not shown to create this failure. The prior ledger-before-confirm ordering exposed the incompatibility with the existing aggregate trigger.

## Cross-tenant audit

Read-only production SQL counted pending_payment bookings with a positive deposit, recorded paid amount at least the deposit, and a succeeded Stripe deposit ledger entry for the same tenant and booking. Result was 1 booking / 1 tenant, $105.60 recorded paid, $105.59 outstanding, 1 unpaid linked job and 1 without operations. No other tenant matched this definition. This is not an exhaustive audit of every possible payment or fee discrepancy.

## Local correction

Validate the active checkout attempt, Stripe account/session, amount, currency, agreement, booking state and existing ledger identity before writing. Calculate the cumulative amount without counting a matched ledger payment twice. Reuse immutable ledger fee values on an identity-matched replay, log fee discrepancies for reconciliation, and defer a new deposit when the Stripe balance transaction is unavailable. Confirm through the existing canonical function, then synchronize the linked job payment status from consistent booking balances. The existing ledger, confirmation, custody and payment workflows remain authoritative. No new charge or receipt workflow was added.

The repair proposal is **not executed**. It requires independent Stripe fee reconciliation first and explicit approval of confirmation events and generated operation schedules. It invokes canonical confirmation for this single booking and updates the derived job payment status. The script defaults to rollback and stops without an explicit psql approval flag. Review it in a staging environment before any production use. No migration is proposed. No automatic rollback of a booking confirmation is safe once notifications, inventory or operations exist. Use a separately reviewed compensating procedure if necessary. Code rollback is the prior backend and OTA, after checking compatibility.

## Booking visibility and rental state

Operational defaults exclude expired, cancelled, completed, refunded and explicitly marked test bookings. Explicit status or historical/test filters restore access. No customer-name heuristics are used. Both list and calendar share the same server filters and cursor scope. Existing pagination and chronology remain intact.

Expired #148, #149 and #151 retain historical reservation rows, but have no return holds. The production availability function excludes inactive bookings unless a real unresolved custody hold exists. The capacity-check function likewise restricts reservations to active booking states or unresolved holds. The misleading “rental in progress” label was a presentation defect. The UI now says “Rental period” where custody cannot be established. It does not infer equipment return, release reservations, or alter inventory. Actual custody state remains available through canonical operation/return workflows.

## Schedule and timezone

For #182, stored all-day rental bounds map to Dec 25 00:00–23:59 in America/Phoenix. Stored event times are 09:00–17:00. Generated delivery is 00:00–02:00 and pickup 21:59–23:59 on Dec 25. These are unconfirmed defaults generated from rental boundaries, not a timezone conversion error or confirmed appointments. The UI labels unconfirmed windows “Suggested” and presents all-day rental periods separately. Recommend separately reviewing generation from event windows or leaving windows unscheduled for office confirmation. No schedule was changed.

## Operational action matrix

| Situation | Previous presentation | Local presentation |
| --- | --- | --- |
| Confirmed, unassigned delivery | List “Assign delivery”, details “Dispatch job” | “Review delivery assignment” / open existing job |
| Delivery assigned, pickup unassigned | Parent job could dominate | Delivery and pickup remain independent; next pending operation is shown |
| Delivery completed, pickup pending | Generic job action | Pickup is next |
| Completed, canceled or expired booking | Date-derived activity or generic action | No next action |
| Technician with permitted operation | Job-level label could conflict | Existing operation-specific authorized transition and verification remain in use |
| Dashboard | “View job” without operation projection | Unchanged “View job”; no unverified transition is inferred |

The shared resolver is used by list, calendar and owner detail. Dashboard data does not contain the operation projection, so it remains a navigation entry point. Assignment review does not create a new assignment mutation. These are remaining UX limitations. Authorized technician transitions still use the existing server-provided action and safeguards.

## Authorization

| Role | Booking and operations | Financial data |
| --- | --- | --- |
| Owner / admin | Existing active workspace permissions | Existing financial capability required |
| Manager | Existing office access | No financial projection or payment filters |
| Technician | Assigned operation only | No financial projection |
| Revoked / inactive | Denied | Denied |
| Other tenant | Denied by tenant-scoped queries | Denied |

Existing authorization, canonical operations, custody, SMS consent, notification and payment collection contracts were retained. Role and cross-tenant production physical acceptance remain open.

## Validation

66 focused Node tests passed across booking list/calendar/detail, operations, financial authorization and payment recovery. One additional PGlite PostgreSQL-engine test passed using the repository ledger, trigger and confirmation functions, including duplicate replay, fee conflict and tenant denial. Native PostgreSQL 17 initialization failed due to the host shared-memory limit, including outside the sandbox. No native concurrency or full production schema execution was proven. The optional native fixture script is included for a suitable host. Root and mobile TypeScript passed. Focused ESLint passed with the repository’s legacy configuration. Browser-rendered screenshots use illustrative fixtures and React Native browser adapters. They are not physical iPhone evidence.

Read-only production catalog and data checks confirmed the relevant fields, trigger and function definitions. The SQL proposal was not executed against production. Native device acceptance, real webhook delivery and production data repair remain unverified.

## EAS compatibility

EAS production iOS fingerprint generation returned `4554768ed8197fe4ca26bbd52975a321e85a274d`. Existing EAS production Build 11 metadata independently reports the same runtime and fingerprint. Build ID `d4234013-7c41-4015-82af-d82350c2ddf3`, finished, store distribution. No native build or OTA was created.

## Release sequence after approval

1. Resolve the P0 fee discrepancy through the approved reconciliation process. Review targeted repair SQL, notification effects and default operation windows with Matthew.
2. Validate on native PostgreSQL and approve PR publication separately. Verify deployment and migration requirements again. No migration is expected.
3. Deploy the backend first with preview costs and release controls reviewed. Validate webhook replay and read-only production health. Execute any separately approved single-booking repair only through the reviewed procedure.
4. Publish an iOS-only compatible OTA only after backend health and explicit approval. Retain the preceding known-good update as rollback target and record its exact ID before publication.
5. Matthew verifies list, calendar, details, payment state, assignments, schedule labels, filters, navigation and enlarged text on a physical iPhone. Keep Phase 5 open until acceptance.

No production writes, customer communications, payments, refunds, pushes, PRs, deployments, migrations, builds or OTA publications were performed during this work.
