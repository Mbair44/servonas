# Jira #173 — Phase 5E consolidated release review

## Recommendation

**NO-GO for PR publication pending assignment compatibility review.** Local visual and regression validation is complete. An explicit rental operation assignment can exist without an active parent job assignment. The existing mobile job screen requires both, so such a technician can be blocked despite the operation being valid in the canonical web workflow. No production records were inspected to establish prevalence. Do not broaden access to fix this. Confirm assignment consistency through an authorized read-only review and decide whether existing assignment workflows should reconcile it or a separately reviewed operation-scoped mobile design is needed.

## Baseline and scope

GitHub main at preflight was `233012042270139bbc957194479bf09bbd476bce`. The local Phase 5D candidate `150f6da8230605efc6c9ac8bad9541c591eaae09` remains on its original branch. Phase 5B–5D were replayed onto main on `codex/jira173-phase5e-local` without conflicts. The approved Phase 4 commit is an ancestor. Main includes the #1208 communication recovery fix and #1209 SEO changes. The original workspace was left untouched.

Phase 5E changes action labels and confirmation wording, authorized balance emphasis, safe-area handling and flexible action sizing. It adds focused tests and review evidence and disables automatic Git deployments for the local release branch in the repository's Vercel configuration. No business logic, database migration, native dependency or payment workflow was added.

## Authorization matrix

| Actor | Booking overview | Financial projection | Operation writes |
| --- | --- | --- | --- |
| Owner / admin | Active workspace | Existing financial capability required | Existing authorized workflows |
| Manager | Active workspace | Omitted | Existing permitted actions |
| Technician | Active workspace and job assignment, with operation-scoped data | Omitted | Active operation assignment and canonical RPC guards |
| Revoked / unauthorized | Denied | Omitted | Denied |
| Other tenant | Denied | Omitted | Denied |

Privileged manifest reads follow workspace and assignment verification. Checklist writes validate the active operation assignment and use existing manifest persistence. The canonical transition RPC retains sequencing, schedule, custody and tenant enforcement. Existing financial and SMS consent logic remains unchanged. The local tests use fixtures, static checks and isolated database tests where applicable. Authenticated production role and cross-tenant acceptance remains open.

## Assignment finding

`set_rental_operation_assignment_v1` permits explicit operation assignments independently of `job_assignments`. The web operation workflow checks the operation assignment. Mobile `requireMobileJobAssignment` requires a job assignment before returning the detail or allowing writes. The new local test confirms fail-closed behavior when the job assignment is missing. A real tenant's assignment consistency has not been checked. Confirm both delivery and pickup employees, including independently assigned pickup staff, before release.

## Validation

- Focused suite: 124 tests, 122 passed and 2 skipped without experimental module mocking. Both skipped tests passed in the separate module-mock run. See the TAP files.
- Root and mobile TypeScript passed. Changed-file ESLint passed with the repository's legacy-config deprecation warning.
- Browser-rendered preview screenshots cover the action wording, outstanding balance in light/dark, and enlarged-text footer. The renderer checks the action button is inside the viewport. These are illustrative browser renders, not native-device acceptance.
- Production iOS EAS fingerprint generated locally matches Build 11 exactly. Read-only channel inspection reports the rollback target in `eas-production-evidence.json`. No build or OTA was published.

## Performance

The list uses two bounded parallel database reads for modern and legacy bookings, with embedded relationships and stable cursors. Calendar loads up to 20 pages of 50, and suppresses incomplete counts. It makes one mobile list request per page, without per-booking requests. A cold job detail uses the existing job request and rental detail request, plus workspace identity and a completion preview when enabled. These are code-path counts, not measured production traffic. Manifest reads and authorization add server-side database requests.

Synthetic PGlite plans on 50,000 bookings and 150,000 items measured 0.365 ms cursor, 4.077 ms overlap and 4.310 ms equipment search execution. Overlap and equipment can scan. These SQL equivalents do not establish production PostgREST plans or latency. See `synthetic-query-plans.txt`. No production SQL was run.

## Vercel preflight

Read-only Vercel inspection found both `servonas` and `servonas-phase1-complete` READY at main `2330120`. Their project IDs are `prj_Iay9xZaB9y5l4RyRVXT3pacNUy8v` and `prj_mjH6u4QK6Lv7yk01HHRtLIIAfxh6`. Repository `vercel.json` disables Git deployment for `codex/jira173-phase5e-local`, consistent with [Vercel Git configuration](https://vercel.com/docs/project-configuration/git-configuration). Both projects deploy the same repository. Live project-specific config application and PR preview suppression cannot be proven without a push or deployment, neither of which was authorized. Confirm the effective project roots and suppression settings before publication.

## Release and rollback

1. Resolve the assignment compatibility finding and obtain Matthew's release approval. Recheck main, effective Vercel configuration and outstanding Phase 4 acceptance.
2. Once separately authorized, publish the backend first to the correct production project. Verify existing clients and the new read/operation routes with authorized test sessions.
3. After backend verification, separately authorize an iOS OTA for the matching Build 11 runtime. Do not release Android or initiate a native build.
4. If mobile acceptance fails, restore the known-good production iOS update group `30218163-0750-48e0-bf82-7cff5a16f6b4` (update `01a29704-bda9-7ee0-96db-42ce59aa1595`) using the approved EAS rollback procedure. Confirm the runtime and device receipt. If backend rollback is needed, use the prior READY deployment for the affected project and confirm compatibility with clients still in use.

No migration is included or required by these changes. No production SQL, push, PR, deployment, native build or OTA was performed.

## Physical iPhone acceptance

- [ ] Confirm Build 11 receives the separately approved update and retains Phase 4 dashboards.
- [ ] Check list search, filters, pagination, calendar month/day and return to the previous view.
- [ ] Check light/dark, enlarged text, small-screen footer and safe-area scrolling.
- [ ] Inspect multi-day bookings, independent assignments, unlinked bookings and canceled/completed states.
- [ ] Verify actual owner/admin and restricted manager responses, technician assignment access, revoked membership and cross-tenant denial using authorized sessions.
- [ ] Verify pickup custody, missing/damaged reports, completion sequencing and notification navigation in an authorized test environment.
- [ ] Confirm existing booking creation, consent and payment safeguards without creating real bookings or charges for testing.

Phase 4 authenticated role, cross-tenant and functional acceptance remains open. Android physical acceptance remains separately tracked. Stop for Matthew's release decision.
