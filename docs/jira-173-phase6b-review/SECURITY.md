# Customer Messaging Authorization & Access Control

Proposed priority P0, tracked separately from Jira #173 Phase 6B. No Jira ticket was created. The master Jira board was unavailable through the connected tools. Search the board for an existing matching ticket before assigning an ID. The earlier GitHub issue search returned no matching security ticket, which does not establish Jira uniqueness.

## Finding

The deployed baseline permits active technicians and other business members to read tenant-wide customer messages, attachments and media through direct database or storage policies. The list security-definer RPC also admits technicians. Mobile detail reads do not check an assignment. The send route checks an active customer assignment for technicians, while web pages and server actions use general workspace authorization. Hiding navigation leaves these paths accessible. The original storage policy also warrants review of its bucket predicate and boolean grouping.

Exposure includes customer phone numbers, conversation text, attachment metadata and media within a tenant. This is a code and policy finding. No production exploitation or customer disclosure was tested or established.

## Candidate

The additive migration introduces an office role predicate, restrictive RLS guards and authenticated search, history, count and legacy-list functions. The predicate checks current membership or ownership, business deletion and linked employee inactivity. Mobile inbox, detail, send, read state, upload preparation and media retrieval require server authorization. Web pages, actions and media use the same predicate. Direct table and storage access is constrained. Service-role access remains privileged and requires application gates.

The technician job action uses a separate route, checks current job assignment and resolves only that job's customer. It does not expose conversation history or the inbox. Existing assignment logic is reused. The job send uses the canonical messaging service and attachment owner validation. No assignment mutation is introduced.

Account-bound notification targets reject missing or different account IDs. Workspace changes clear tenant queries. Authorization failures evict cached customer conversation queries. Media endpoints use authenticated requests and no-store responses. Native image cache behavior and notification delivery on physical devices remain to be verified.

## Separate P0 acceptance and closure

- Owners, admins and managers with current membership can access their own tenant's conversations. Staff, technicians, inactive employees, revoked members and other tenants cannot use the general inbox, detail, send, read, upload, media, web actions, direct tables or storage.
- Assigned technicians can send only to the assigned job's customer. Unassigned and revoked technicians are denied. Review operational requirements before any further restrictions.
- Verify actual deployed policy inventory, bucket privacy and privileged callers. Review the exact migration, preflight, verification and rollback before any production approval.
- Retain isolated API, RLS, storage, revocation, consent and idempotency evidence. Require independent review and separately authorized deployment and post-deployment evidence before closing the P0.

Local evidence is in VALIDATION.md and the validation harness. No production SQL was run. Rollback restores broad access and is an emergency option requiring separate approval. The P0 remains open until owner review and separately approved remediation are complete.
