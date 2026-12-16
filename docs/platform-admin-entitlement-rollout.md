# Platform administrator entitlement rollout

Tax lifecycle processing must remain globally paused throughout.

1. Obtain explicit owner approval of each Auth UUID. Confirm the account is email-confirmed, not deleted or banned, and can sign in. Do not infer approval from its email domain.
2. Schedule a coordinated database and application rollout. Restrict access to platform administration and legacy platform APIs during the transition. The currently deployed application still has a domain-only gate.
3. As the database owner, provision only the approved UUIDs in public.admin_users. This is a privileged operation requiring separate owner authorization. Verify the rows against auth.users and keep an independent database-owner recovery session.
4. Apply 20261216183334_require_explicit_platform_admin_entitlement.sql. Its preflight aborts if no active confirmed administrator exists. It removes client write privileges and introduces the entitlement RPC.
5. Deploy the matching application revision once. No preview deployment is required. Verify the approved administrator can access the platform console and tax controls, and that an unentitled confirmed domain user and a tenant owner cannot access platform routes or direct admin RPCs. Verify tenant membership access independently.
6. Keep global tax processing paused. If application rollout fails, keep platform routes restricted and repair the application. Do not restore the domain-only database guard. Use the independent database-owner session to repair an approved entitlement if necessary.

The migration is database-only. The application authorization changes require one application deployment. Do not apply or deploy either part without owner approval.
