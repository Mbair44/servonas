# Jira #173 · Phase 5C review

## Scope

The local candidate activates Calendar alongside the existing booking list. Month view shows unique bookings per date and independent delivery/pickup indicators. Day view provides a chronological agenda. Today, month/day navigation, search, applicable filters, New Booking and existing authorized job navigation remain available. The list retains its own date filter. Calendar uses its selected window instead.

The calendar preserves its selected date and mode across list switches and navigation. Existing booking overview fallback remains for bookings without a linked job. Full detail redesign remains Phase 5D.

## Read contract and security

The existing mobile booking-list endpoint accepts `calendarWindow=true` with a bounded custom date range. It includes rentals overlapping the window and bookings with operations scheduled within it. Calendar projections include active employee IDs for assignment filtering. The existing server membership and office checks, tenant-scoped queries and financial projections remain authoritative. Only owner/admin users with financial access receive payment data. Technicians cannot use this office endpoint.

Pages contain at most 50 bookings. Calendar loads at most 20 pages and suppresses counts until the window is complete. Larger windows require Day view or narrower filters. Failed requests show an error instead of partial counts. Calendar dates use the business timezone and local date arithmetic. Rental end timestamps are treated as exclusive.

## Screens

The numbered PNGs in `screens/` are browser-rendered previews of the shared React Native components using a local adapter and illustrative fixtures. They include light/dark month views, a selected agenda, multi-day rentals, pickup on a separate date, filters, an empty day, small screen, enlarged text and Day view. They are not native device screenshots. Browser checks also exercise view restoration and the existing booking overview fallback.

## Validation

* 15 focused Node tests passed, covering calendar arithmetic, DST, overlapping rentals, independent operations, filtering and the existing booking list security and pagination tests.
* Local PostgREST/PGlite integration passed tenant RLS, restricted financial projections, calendar operation-only matches and staff denial. Fixtures are synthetic.
* A synthetic 5,000-booking SQL proxy returned 51 rows in 1.756 ms execution and 0.380 ms planning. This is a local approximation of the calendar query, not a production query plan or latency guarantee.
* Mobile TypeScript passed. Focused lint reported zero errors and two existing warnings in `booking-details.tsx` at lines 81 and 649.
* Read-only EAS inspection identified production iOS Build 11 `d4234013-7c41-4015-82af-d82350c2ddf3` with fingerprint `4554768ed8197fe4ca26bbd52975a321e85a274d`. The production-environment EAS fingerprint generated from this candidate matches exactly. The existing production update `01a29704-bda9-7ee0-96db-42ce59aa1595` reports the same runtime. No build or update was published.

## Release dependencies and acceptance

The backend contract change must be deployed before a future mobile update. No migration or native dependency is proposed. Production query plans and authenticated role/cross-tenant behavior still require authorized acceptance. Matthew’s physical iPhone visual and navigation review remains pending. Android physical acceptance and the outstanding Phase 4 authenticated acceptance remain separate and open.

GO for Matthew’s visual review. Publication and Phase 5D remain unapproved.
