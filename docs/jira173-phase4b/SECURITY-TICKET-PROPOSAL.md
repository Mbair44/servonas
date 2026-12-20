# Restrict technician customer-message reads to assigned customers

Proposed separate security work. No ticket has been created.

## Finding

The active-technician policies in migration `20261212000200_mobile_technician_messaging_access.sql` permit tenant-wide reads of customer messages, attachments and stored media. The mobile conversation-list RPC also groups all tenant messages. Message detail queries scope by tenant and conversation key, without an assignment check. The send endpoint separately checks active job assignments through `canReplyToMobileConversation`.

## Proposed scope

- Allow active technicians to read only conversations for customers on their currently assigned, active jobs. Define the eligible job lifecycle and treatment of historical assignments with the product owner. Deny unmatched phone-only conversations until an explicit verified customer association exists.
- Preserve owner, admin and manager access under existing office rules. Retain the existing send restrictions and idempotency safeguards.
- Enforce the same predicate in list, detail, unread, attachment and media paths, including direct Data API and Storage RLS access. Audit security-definer functions, grants and service-role routes for bypasses. Review the media policy's boolean grouping and bucket restriction.
- Revalidate active membership, employee and technician status, and assignment on each read and send. Revocation must remove access promptly, including previously issued media URLs within their configured lifetime.
- Test two technicians in one tenant, two tenants, role changes, revoked assignments, inactive employees, attachment access and direct Data API requests. Preserve office and mobile client compatibility, including pagination and notification deep links.

## Duplicate search

Servonas GitHub issues were searched across open and closed issues for “technician messaging”, “messaging permissions”, “technician messages”, “customer messaging” and “messaging RLS”. No matching results were returned. The Jira master board was unavailable through the connected tools, so duplicate status on that board remains unverified. Search the Jira master board before creating a ticket. No identifier has been assigned.
