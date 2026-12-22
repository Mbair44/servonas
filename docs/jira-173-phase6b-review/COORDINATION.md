# Workstream coordination

Read-only remote branch checks at review time found main at 32f7d3ef0f746cb2ad418ae45debbe102d617306. The observed production deployment was READY at that same SHA. Main includes the MMS photo hotfix merge #1218 and Phase 5 final remediation #1219. No deployment was initiated.

## Phase 5.1

codex/jira173-phase51a-readiness was b2588a6f3c495895bfe7df7599a3e884d5b49343. Its changes include the shared job detail screen, mobile API client, booking list/calendar/detail, dashboard and assignment contracts and migration. This candidate also edits the job detail screen to link to the assigned-job messaging route. Preserve the Phase 5.1 assignment controls and guard when integrating that file. This candidate does not change the assignment mutation route, shared assignment contracts, assignment sheet or mobile API client. Its SQL migration is additive and separately named.

## SMS persistence

codex/sms-persistence-reconciliation was 83a47279293130e9321e8eb602fbfb5a2d0caf80 and was not in main. It changes the mobile conversation send route, canonical service, gateway and reconciliation ledger. This candidate changes the same send route for authorization and uses the existing service. Preserve the pending persistenceWarning handling and gateway/ledger changes when integrating. New and assigned-job send routes must also propagate the reconciled service behavior. The pending persistence fix is not included in this candidate.

## MMS

codex/mms-photo-upload-hotfix was 124dc14c8b70672c5dde813c07ed56037b8ce007. Main contains the separately merged #1218 hotfix. This candidate changes web messaging actions only to replace the authorization gate and preserves main's upload behavior. Compare any further unmerged upload changes before integration. The existing gateway validates attachment ownership and content. No upload fix is independently reimplemented.

Recheck main, deployment and the live workstream branches before integrating. Resolve shared files manually, preserve both sets of safeguards, and rerun the isolated tests. This review does not authorize merging or deploying.
