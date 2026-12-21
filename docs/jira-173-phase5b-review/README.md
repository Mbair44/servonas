# Jira 173 · Phase 5B local review

## Decision

GO for Matthew’s local design and behavior review. Publication remains NO-GO pending approval, deployment planning and runtime verification. Phase 5C has not started.

## Baseline and scope

The isolated branch `codex/jira173-phase5b-local` starts at `f95dc82399f5ef46ea44fc100c5d847ae55a2e04`. The approved Phase 4 commit `230e01f49dd86d4cbba68ae0fd02a7c2e451a364` is an ancestor. The intervening #1207 change concerns paid booking communications. The production deployment record was READY at the baseline during preflight. No production state was changed.

The supplied Jira references are scope boundaries. The ChatGPT master board’s current ticket statuses were not independently verified. Phase 4 authenticated role, cross-tenant and functional acceptance remains open.

## Screens

The seven PNGs under `screens/` show populated light and dark lists, filters, an empty result, a small screen, active filters and enlarged text. They use fictional customer and employee data. They are Chromium renders of the React screen using a local React Native adapter and illustrative icon equivalents. They do not establish iOS or Android device acceptance. The calendar control is disabled until Phase 5C.

## Read contract

`GET /api/v1/mobile/businesses/:businessId/booking-list` uses the existing bearer verification, current workspace membership and RLS-bound client. Responses are private and non-cacheable. The endpoint permits office roles only. It explicitly projects customer, product and independent operation information. Financial fields are selected and projected only for owners and admins with the existing financial capability.

Parameters include `range` (upcoming, today, past, custom or all), inclusive local `from` and `to` for custom dates, `q`, booking `status`, authorized `payment`, technician `employee`, `unassigned`, `operation`, `operationStatus`, `limit` (1–50) and opaque `cursor`. Search supports booking and job numbers, names, email, normalized phone and current inventory names. Historical renamed or deleted equipment snapshots are not searched.

Today and custom ranges include overlapping rentals. Upcoming includes rentals still active at the start of today. Past includes rentals ending at or before today’s local midnight. Legacy bookings without a rental timestamp use their stored rental date and event time. The two ordered streams are merged with unique ID tie-breakers and separately tracked cursor positions. Cursor scope binds the user, tenant, filters, financial capability and timezone. There is no capped total.

The mobile screen preserves filter, search, loaded query pages and scroll offset within the workspace session. Workspace or account changes clear local view state and tenant queries. New Booking uses the existing wizard. Linked bookings open the existing authorized job screen. Unlinked bookings show a read-only overview. Full details, assignment mutations and calendar remain later work.

## Authorization matrix

| Actor | List | Payment status and filter | Evidence |
|---|---|---|---|
| Owner | Yes | Yes | Local fixture and projection tests |
| Admin | Yes | Yes | Local authorization and projection tests |
| Manager | Yes | No | Local fixture and forbidden-filter tests |
| Technician or staff without office role | No | No | Local authorization tests |
| Revoked member | No workspace | No | Membership projection tests |
| Other tenant | No access to requested tenant | No | Workspace tests and synthetic RLS fixture |

Existing mobile financial policy grants the dashboard capability to owners and admins. No manager permission was broadened. Actual authenticated production role and cross-tenant acceptance remains unverified.

## Performance and dependencies

The read uses two bounded queries in parallel for modern and legacy dates, each with at most page size plus one rows and embedded relations. There are no per-booking network requests. Existing authorization and business-timezone lookups add requests. Search uses inventory names and the inventory-item relationship, avoiding a full scan of historical item snapshots.

Synthetic PGlite EXPLAIN on 50,000 bookings and 150,000 items showed an interval-index scan and incremental sort for a cursor query, around 0.3 ms locally. Overlap filtering used a sequential scan and top-N sort, around 4 ms. Inventory search used the inventory-item index and a booking scan, around 4 ms. These are illustrative SQL equivalents, not production PostgREST execution plans or latency guarantees. Review representative production plans before release. An index on business, rental end, rental start and ID may help overlap queries at scale. No migration is included or authorized.

The new backend route must deploy before a compatible mobile release. No new native modules or dependencies were added. Local Expo iOS fingerprints for the clean baseline and candidate both equal `801d65df2a0c9143cef47a753e53dcd1f40eaf8a`. This differs from the supplied Build 11 runtime fingerprint `4554768ed8197fe4ca26bbd52975a321e85a274d`. The local comparison supports unchanged native inputs. Confirm the EAS environment and runtime match before any OTA decision. No build or OTA was initiated.

## Validation

- Mobile and root TypeScript checks passed.
- Twelve focused unit tests cover role projection, search normalization, filters, date boundaries, cursor scope, navigation, view state and appearance.
- Local PostgREST 16.8 against an isolated PGlite fixture passed search, filtering, tenant RLS, financial omission and mixed-stream pagination. This is a synthetic schema and policy, not production Auth or RLS acceptance.
- Chromium preview exercised New Booking navigation and filter interaction. Screens include small and enlarged-text layouts.
- Focused lint and diff checks are recorded in the handoff. No full repository suite was run.

## Remaining acceptance

Matthew’s physical iPhone review should cover list scrolling, keyboard dismissal, filter selection and reset, navigation back from a job and the creation wizard, pull-to-refresh, slow/offline recovery, dynamic text and dark appearance. Verify existing deep links and notifications without sending real messages. Android device acceptance remains under #123. Verify actual authenticated roles and tenant isolation in an authorized test environment before release. No real bookings, payments or notifications were created.

## Reproduction

Run `node --import tsx --test tests/mobileBookingList.test.ts tests/mobileBookingListView.test.ts` for unit tests. Run `node scripts/jira173-phase5b-preview/render.mjs` for browser screenshots with Chrome installed. Run `node scripts/jira173-phase5b-preview/query-plans.mjs` for synthetic query plans.

The optional `postgrest-integration.mts` harness takes `JIRA173_PGLITE_SOCKET_MODULE` pointing to the local PGlite Socket ESM module and `JIRA173_POSTGREST` pointing to a PostgREST executable. It binds only loopback ports 18973 and 18974. The temporary socket bridge was installed outside the repository. No project dependency or production database was changed.

Reference documentation for the embedding approach is [PostgREST resource embedding](https://docs.postgrest.org/en/stable/references/api/resource_embedding.html).
