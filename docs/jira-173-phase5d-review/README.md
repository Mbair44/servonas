# Jira #173 — Phase 5D review

## Scope

Local candidate based on Phase 5C `e422e98eb24a5c50682e963fe2f111eb80dd90f0`. The booking workspace presents customer and location, independent delivery and pickup schedules and assignments, equipment and accessories, existing manifest, notes and authorized financial summary. Assigned jobs surface operation-specific actions and verification. Existing completion and physical-return workflows remain in use. Unlinked bookings open a read-only booking workspace. List, calendar and notification entry points retain their existing authorization checks.

The calendar has a more compact header and a clearer current-day indicator in dark mode. No native dependency or migration was added.

## Authorization matrix

| Actor | Booking detail | Financial fields | Operational changes |
| --- | --- | --- | --- |
| Owner / admin | Active workspace, office access | Existing financial capability required | Existing authorized job and completion workflows |
| Manager | Active workspace, office access | Omitted | Existing permitted job actions only |
| Technician | Active workspace and assigned job | Omitted | Explicitly assigned operation only, existing database guards |
| Revoked / unauthorized | Denied | Omitted | Denied |
| Other tenant | Denied | Omitted | Denied |

Assigned scope also applies when an office user explicitly opens an assigned job. The server validates workspace and job assignment before privileged manifest reads. Checklist writes use existing manifest validation and operation assignment checks. Operation transitions use the existing assigned-operation RPC and its sequencing and custody safeguards. Existing notification and billing orchestration is retained. No new production actions were executed.

## Validation

- Focused local tests: 60 passed, 0 failed. Coverage includes detail projection and authorization, booking list/calendar, financial authorization, workflow, manifest, custody, and lifecycle regression tests.
- Root and mobile TypeScript: passed.
- ESLint on changed TypeScript/TSX files: passed.
- iOS production EAS fingerprint generation returned `4554768ed8197fe4ca26bbd52975a321e85a274d`, matching the supplied Build 11 runtime fingerprint. Read-only fingerprint generation only. No build or update was published.
- Screenshots are local Chrome renderings of the shared workspace using an illustrative fixture and a React Native browser adapter. They are not iPhone or Android screenshots. The renderer is `scripts/jira173-phase5b-preview/render-details.mjs`.

## Screens

01–02 owner light and dark; 03 technician delivery; 04 upcoming delivery; 05 delivery completed / pickup pending; 06 multi-day; 07 completed; 08 manifest; 09 restricted manager; 10 unlinked booking; 11 small screen; 12 enlarged text; 13 equipment verification.

## Remaining acceptance

Matthew should review the visual package and validate on a physical iPhone after a separately authorized release. Authenticated production role and cross-tenant acceptance remains open, including the outstanding Phase 4 items. Verify real assigned-job restrictions, independent pickup and delivery, physical-return exceptions and existing notifications in an authorized environment. Android physical acceptance remains under #123.

Technicians must have the existing job assignment as well as the relevant operation assignment. A separately assigned operation does not grant general job access. Unlinked bookings are read-only in this phase. Browser previews cannot establish native layout, accessibility or device behavior.

## Release boundary

Backend routes must be deployed before a compatible mobile update if release is later approved. No migration or native build is proposed based on local changes and the matching fingerprint. No push, PR, deployment, production SQL, native build or OTA was performed. GO for owner visual review only. Phase 5E and publication require separate approval.
