# Customer Messaging Authorization & Access Control

Proposed separate P0. Reconcile against the master Jira board before creating a ticket. No ticket was created through the available connectors.

## Finding

The deployed baseline admits active technicians and other members to tenant-wide message reads through RLS, Storage policies and the legacy list RPC. Mobile detail and web server actions have broader access than the approved office-only policy. The former technician send route checks assignment, but the general inbox and history remain accessible. Potential exposure includes customer phone numbers, message bodies and attachments within the tenant. The Storage policy also has a bucket predicate grouping issue. No production exploitation or disclosure was tested or established.

## Remediation

The proposed migration constrains message and attachment reads to current office membership or canonical ownership, denies direct client mutations, and adds restrictive Storage guards including an anonymous guard. The preflight identified an anonymous policy for another bucket that otherwise permits this bucket. The bucket is private. The server gates mobile inbox, detail, send, read state, upload and media, and web pages, actions and media. The assigned-job route resolves the current assignment and customer and uses the canonical sender without returning history.

The old list RPC is constrained and new search, history and count functions enforce the same scope. The send-request ledger is service-role only in the observed production grants. Direct authenticated message and attachment writes are revoked. Service-role callers remain privileged and require the application checks.

## Privileged access review

- The production catalog scan of functions referencing customer messages or attachments found the legacy list RPC, booking SMS history, inbound push enqueue/reconciliation and customer merge preview/confirm. The list RPC is restricted by this candidate. Booking history and push workers have service-role-only execute grants. Merge functions call the owner/admin same-tenant authorized-pair helper and expose merge counts rather than general message content. Recheck definitions and grants in preflight.
- The inbound Twilio webhook verifies provider requests before persisting inbound records. Media processing, historical import and cleanup operate as service role in server workers. The gateway writes delivery status using the tenant and provider message ID. The canonical sender reserves requests and now validates attachment ownership, byte length and file signatures before issuing provider URLs. Signature checks do not constitute full media decoding or malware scanning.
- Web and mobile media routes authorize the user before service-role downloads. Upload preparation creates a random tenant-bound draft path. Push dispatch rechecks active device, active employee, current office membership or canonical ownership and notification preference before including content. Account-bound links and cache eviction prevent cross-account navigation.

## Storage capability limits

The private bucket permits short-lived path-bound signed upload capabilities. Supabase documents signed upload URLs as valid for two hours. Previously issued tokens cannot be individually revoked by changing membership or RLS. Do not assume a policy change invalidates them. Use non-upsert issuance, validate ownership and bytes before sending, clean up abandoned drafts, and allow existing capabilities to expire. Real Storage-service acceptance remains outstanding.

## Closure

Keep independent P0 acceptance and closure evidence. Verify production policies and privileged functions again, run the isolated role and direct-access tests, and obtain separately authorized deployment and post-deployment verification. Rollback widens access and requires explicit emergency approval. No production mutations were performed.
