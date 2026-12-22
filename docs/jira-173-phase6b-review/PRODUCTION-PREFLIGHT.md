# Read-only production preflight

The Supabase catalog was queried with SELECT statements only. No customer messages, credentials or sensitive environment variables were retrieved.

- RLS enabled on messages, attachments, send requests and storage.objects.
- customer-message-media is private, with a 5 MiB limit and JPEG, PNG, GIF, MP4 and 3GPP MIME types.
- Existing message and attachment policies admit members and active technicians, and allow office writes. Existing anon/authenticated table grants are broad. The send-request ledger grants access to service_role only.
- Storage has an anonymous permissive policy excluding a different bucket. The proposed restrictive guard explicitly excludes customer-message-media for anon.
- The proposed migration version was absent. A single active business lacks a matching owner membership. The candidate recognizes canonical ownership in addition to office membership, consistent with existing workspace behavior.
- The role helper checks business membership roles. No granular permission tables for messaging were found in the catalog. Recheck any new permissions before approval.

The queries for a fresh preflight are in sql/01-preflight.sql. This snapshot is advisory and must be refreshed immediately before any approved production operation.
