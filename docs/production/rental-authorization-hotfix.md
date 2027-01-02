# P0 rental authorization incident

Origin: Jira #127, migration `20261226000100_jira127_authorization_candidate`.

## Evidence

The migration's mixed-record loop revokes table and column SELECT, then grants only operational columns. It includes inventory_items, rental_themed_banners, job_addon_catalog and rental_bundles. The restriction is intentional. Production reports RLS enabled and no authenticated table SELECT on the first two tables. A read-only transaction using the actual Copper State Bounce owner's JWT subject and the authenticated SQL role reproduced 42501 on inventory.daily_price_cents and banners.acquisition_cost_cents. The owner's financial authorization returned true and the guarded inventory view returned 18 rows. This is SQL impersonation of the real owner, not a browser login.

The inventory page also requests protected catalog prices, tax fields and package data. Related affected surfaces include marketing SEO, promotion preview and the website editor. The patch uses the existing guarded financial views for their direct inventory reads. The rental page checks the workspace financial authorization before tenant-scoped server reads. Restricted users receive operational information only. Mutation actions retain their owner/admin check and now require financial authorization. The public banner lookup additionally scopes joined records to the tenant.

The production privilege audit found partial SELECT grants on bookings, booking_items, jobs, customers, services, rental_bundles, job_addon_catalog and other mixed tables, including booking settings, discounts and reporting records. These are not all defects: many are intentional boundaries. Review queries using wildcards or protected columns against their intended audience. Assisted booking and the main tenant booking loader already use server-side reads; the assisted booking action tests cover restricted booking and package selection. Other workflows using authenticated clients for protected fields remain candidates for follow-up review.

## Release decision

**NO GO for production application or deployment yet.** No production writes, grants, migrations, deployments or Jira transitions were made. No SQL migration is needed for this patch: the existing guarded views and write triggers already enforce the financial boundary. Do not restore table-wide SELECT.

The isolated PostgreSQL regression suite passed against the Jira #127 migration with synthetic tenants. It exercises owner writes, protected reads, manager grant and revocation, staff and cross-tenant denial. Unit tests cover banner tenant filters, package tenant validation and error messages. Assisted booking and package tests passed. Full workspace type checking is blocked by missing installed dependencies, including zod and mobile packages. A browser session and complete checkout, banner selection and package flows have not been validated against a deployed candidate. Run a clean dependency install, type check and the full application build in CI; then exercise owner create/edit/archive, manager grant/revoke, employee denial, customer add-ons, assisted booking and package checkout in staging. Verify existing booking and payment records remain unchanged. Obtain GO after those checks and review the focused PR. No data repair is proposed.

## Rollback

Revert the application PR if staging or production checks fail. The patch contains no database changes or data migration. Keep Jira #127's financial restrictions in place. Link the incident to Jira #127 in the tracker when access is available; do not change its status.
