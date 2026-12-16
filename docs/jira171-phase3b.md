# Jira 171 Phase 3B

Delivery remains disabled. No tenant is activated by the migration.

## Authorization and settings

The worker checks the business owner or tenant membership role and the existing New Bookings preference independently. The tenant owner and tenant administrators have financial access under Jira 127. An assigned collection permission does not grant financial access. Managers require explicit workspace enablement and have no financial access. Staff and platform-only administrators are excluded.

Employee preferences remain authoritative for employees. The workspace settings table stores a fallback New Bookings value for users without an employee record, plus manager eligibility and privacy mode. Defaults are enabled for eligible recipients, with detailed previews. The authenticated settings RPCs check tenant access. Only a tenant owner or administrator may change manager eligibility.

The existing web employee notification settings can continue using the existing preference RPC. A later small extension could use the new settings RPCs for owners without employee records, privacy mode and manager eligibility. No web or mobile settings interface is changed here.

## Delivery

The durable confirmation event identifies one canonical rental booking or service job. Expansion locks pending events and inserts at most one delivery per event and installation. A registration ID identifies a database row. An installation ID identifies the app installation across token rotation. Expo tokens can change and are never used as logical delivery keys. Registrations without an installation ID are excluded.

Claims use row locks with skip-locked behavior and expiring leases. Before each submission, the database checks the activation boundary, current workspace authorization, preferences and current active registration ownership. It resolves the current registration for that installation and records its version. The submission token protects completion. An expired processing lease can be reclaimed. An expired submission lease is quarantined because Expo may already have accepted the request.

Expo tickets and registration versions are retained. Receipt polling uses the existing Expo adapter. DeviceNotRegistered deactivation is guarded by the captured registration version. Temporary rate limits use bounded retries with backoff. Timeouts, malformed acceptance and server errors are uncertain and are not automatically resubmitted. This can miss a notification and avoids deliberately risking duplicate external delivery. Expo does not provide an exactly-once guarantee.

The post-commit after hook is best effort. The existing mobile inbound cron also processes a bounded booking batch and receipts after message processing. Booking failures cannot invalidate a confirmation. The booking worker uses up to five concurrent sends and a ten-item submission batch. No additional schedule is created.

## Payload and examples

Navigation data contains only type, version, businessId and either bookingId or serviceJobId. No customer details or totals are included. Examples below use fictional data.

| Recipient or booking | Title | Body |
| --- | --- | --- |
| Owner with financial access | New Booking — Example Rentals | Jessica Smith booked Castle for Dec 27. Total: $232.85. Booking #156 |
| Administrator with financial access | New Booking — Example Rentals | Jessica Smith booked Castle for Dec 27. Total: $232.85. Booking #156 |
| Enabled manager | New Booking — Example Rentals | Jessica Smith booked Castle for Dec 27. Booking #156 |
| Privacy mode | New Booking — Example Rentals | A new booking has been confirmed. |
| Mixed cart, financially restricted | New Booking — Example Rentals | Jessica Smith booked Party Package, Table for Dec 27. Booking #156 |
| Service, financially restricted | New Booking — Example Services | Jessica Smith booked Cleaning for Dec 27. Service booking #abcdef12 |
| Manual, financially restricted | New Booking — Example Rentals | Jessica Smith booked Castle for Dec 27. Booking #156 |

Manual events exclude the original creator. Other eligible recipients receive the same policy-filtered format. The existing mobile navigation handler ignores payloads without a customer conversation key, so older clients may display the OS notification and do nothing when tapped.

## Future activation

Obtain separate owner authorization after native concurrency, full migration-chain and confirmation integration validation. Complete and validate Phase 3C navigation first. Review EAS fingerprint runtime compatibility and Android behavior for the installed client population. Release compatible mobile updates or native builds under separate authorization as required.

The authorized operator can enable the singleton control for all tenants. The transition trigger sets a fresh activation timestamp. Only events confirmed at or after that timestamp are eligible. Suppressed events remain suppressed. No historical backfill is performed. Preserve all preferences and manager settings. Monitor aggregate outcomes without logging payloads. Emergency disablement sets enabled to false and leaves messaging independent. Reactivation establishes a new boundary and excludes older queued work. No activation command is run by this phase.

## Phase 3C handoff

Add validated routing for version 1 booking_confirmed payloads. Restore authentication, select the indicated authorized workspace, then open rental booking details or service job details using the canonical ID. Handle foreground, background and cold-start responses once. Show a safe unavailable state for revoked access or missing entities. Reuse New Bookings settings and expose privacy and manager controls only according to the backend permissions. Test Android notification channels, tap behavior and cold starts alongside iOS. Check the Expo fingerprint runtime and EAS channel compatibility before any separately authorized release.

## Targeted authorization remediation and remaining coverage

The settings RPC now resolves the current tenant role and requires an explicitly
true authorization predicate. Manager eligibility is controlled by tenant
owners and administrators. Personal settings cannot change manager eligibility.
The getter uses the same membership checks.

Missed-call recovery creates a pending job after a conversation reports a
booking. It replies to the customer that the appointment is booked, although
the stored intake remains unverified and the job is pending. This path can
later be confirmed through the office workflow without a registered origin.
Assistant-created appointments are stored as scheduled jobs and presented as
scheduled to the operator. The status does not establish customer confirmation,
and the scheduled state has no transition to confirmed. These paths can
represent real customer appointments and require explicit Phase 4 acceptance
review of their notification semantics and origin capture. No historical
backfill is authorized.

Public setup service remains part of rental checkout. New estimate conversions
create pending manual jobs with an origin. Assisted rental creation captures
the origin transactionally, including zero-total confirmation. Full application
integration and native database validation remain outstanding.
