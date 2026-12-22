# Customer Messaging Authorization & Access Control

**Proposed priority P0.** Reconcile with the master Jira board before creating a ticket. No ticket ID assigned. Related work is Jira #173 Phase 6B.

## Finding and impact

Legacy membership and technician policies, storage access and the list RPC permit general customer conversation access beyond the approved office roles. Mobile detail and web actions also require tighter authorization. Exposure may include phone numbers, message bodies and attachments within a tenant. No production exploitation was attempted.

## Acceptance criteria

- Current owners, administrators and managers can access their own tenant’s general conversations. Staff and technicians cannot access the inbox, history, read-state, send, upload or media endpoints.
- Assigned technicians can send only to the assigned job’s customer. No history is returned. Revoked memberships, inactive employees, unassigned technicians, anonymous users and cross-tenant users are denied.
- Direct table mutation and Storage access cannot bypass canonical sending, consent, attachment ownership, content validation or reconciliation. Existing signed capabilities expire independently of membership revocation.
- Verify role and tenant RLS, real local Storage signed path restrictions, revocation and assigned-job photo flow with synthetic data and a fake provider. Verify no duplicate or uncertain resend.
- Independently review the migration, privileged RPCs, deployment sequence and emergency containment. Preserve assignment and SMS/MMS workstreams.

## Closure evidence

Attach the reviewed candidate SHA, targeted CI links, isolated Storage results, read-only preflight, approved migration history and post-deployment authorization verification. Record owner approval and device acceptance separately. Keep this ticket open until production remediation and verification are separately authorized and complete.
