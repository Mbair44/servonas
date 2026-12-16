# Jira #144 operational remediation

## Evidence and limits

The employee checklist uses physical reservation quantities grouped by resource.
Booking descriptions and electrical snapshots use listing quantities. A resource
requirement may legitimately have a multiplier or map multiple listings to one
resource. The ledger has a unique booking-item/resource constraint. Repeated
projections are now ignored when identical and rejected when inconsistent.
The actual cause for job #137 remains unconfirmed without comparing its rows.
Use docs/production/jira144-job-manifest-readonly.sql with the authorized
business ID to compare booking items, allocations, package expansion and the
saved electrical snapshot. Do not change historical bookings to fix display.

The job page previously rendered a false coverage flag as requiring staff
confirmation even when no generator was requested. The replacement distinguishes
requests, approval and unknown requirements. Employee electrical quantities are
reconciled with accepted booking lines and inconsistent snapshots lose approval
in the presentation only.

Existing accepted amendment triggers refresh electrical snapshots on applied
legacy amendments and committed revisions. The new migration corrects future
office-review state for unsure customers and unapproved generators. The preview
previously omitted electrical impact. It now shows a read-only prospective
assessment, with an unverified result if configuration cannot be loaded.

The existing reminder trigger updates queued, unstarted messages after snapshot
or schedule changes. SMS generation also reads the current snapshot at send time.
The job page previously showed SMS status only; it now exposes stored reminder
text when available. No sent message or historical snapshot is rewritten.

## Release and acceptance

Review the new migration before applying it through the normal authorized
process. It replaces two functions, without a historical backfill. Verify the
accepted amendment triggers and queued reminder behavior in a disposable fully
migrated Supabase environment. Confirm job #137 against the read-only evidence
before declaring its production discrepancy resolved. Verify both employee
interfaces and approval/unknown states, and confirm sent messages stay unchanged.

For #153, retain the 29 previously passed synthetic assertions. Remaining
validation is a native two-session stock contention fixture and a full-schema
migration rehearsal, including ACLs, RLS and trigger interactions. See
docs/jira144-153-validation.md. No ledger changes are included here.

Unscheduled operation windows belong to #126. Device specifications and
instructions require owner configuration. No electrical specifications are inferred.
