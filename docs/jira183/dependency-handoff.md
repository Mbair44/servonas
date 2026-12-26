# Financial dependency handoff

No external issue updates or merges were made. These are review requests for
the respective owners before production release.

## Jira #127

Local reference `codex/jira-127-financial-auth` at `a9844e80`.
Review `lib/access.ts`, `lib/mobileApi.ts`, the #127 operational summary RPC
and #183 financial dashboard/notification authorization together. Verify active
workspace membership, deactivated and banned users, technician redaction and
manager permissions. The deployed legacy add-on RPCs permit managers through
`has_business_role` while `canManageFinancials` excludes them. Resolve the
policy with the owner and test server grants as well as UI visibility. Do not
expand notification eligibility implicitly.

## Jira #136

Local reference `codex/jira-136-release-a` at `257c530c`. Verify amendments
and recovery share financial locks and revision checks, invalidate superseded
authorization and preserve historical payments and tax. #183 local tests cover
a stale amendment versus checkout claim. The legacy `save_job_addon` and
`remove_job_addon` deployed definitions assign a generated column and save
uses a conflict target without the partial-index predicate. PostgreSQL controls
reproduced 428C9 and 42P10. #136 must own remediation and acceptance of these
paths or explicitly exclude them from the combined release. Do not infer that
the newer standalone amendment path fixes the legacy RPCs.

## Boundary

These are local branch snapshots, not proof of a merged or deployed fix.
A standalone #183 review can proceed with these dependencies documented.
Release requires owner confirmation that affected legacy paths are safely
excluded from the release boundary or fixed and tested by their owners.
