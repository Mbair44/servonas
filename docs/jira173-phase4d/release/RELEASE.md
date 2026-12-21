# Phase 4 release sequence

All release steps require Matthew's separate approval. No production SQL or deployment was performed in Phase 4I.

## Preflight

Verify the approved SHA, current main, production schema and current reporting definitions with the read-only `preflight.sql`. Capture a fresh schema and grants snapshot. Confirm the two migration versions are absent, the new objects do not exist and the existing reporting functions match the deployed schema. Recheck current locks and direct integrations. Record the previous Vercel deployment and EAS group. Do not run a blanket migration push.

## Manual migration order

Matthew may execute the complete files in separate SQL editor sessions after approval:

1. `20261220190000_jira173_dashboard_preferences.sql`
2. `20261220234024_jira173_financial_dashboard.sql`

Each file has its own transaction. The pair is not atomic. The preference foreign keys can lock referenced tables. Use a quiet window and agree on a lock timeout before execution. Stop on any error. Manual execution may not record migration history. Reconcile history separately.

The financial migration adds only the mobile RPC. It leaves existing reporting functions, grants, policies and calculations unchanged. The new RPC requires current owner/admin access and an existing reporting membership. If that membership is missing, it returns unavailable. It follows live report treatment of ready invoices.

## Verification and deployment

Run `postflight.sql` read-only. Verify the new RPC owner, search path and grants, preference table RLS and direct access restrictions. Compare legacy function definitions, grants and policies with the preflight snapshot. Test owner/admin access and manager/technician denial using approved identities.

Coordinate the merge with the production API deployment only after migrations pass. Smoke-test the currently published mobile app and web reporting before any separately approved iOS OTA. Confirm build 11 runtime and the latest production group again.

```sh
cd apps/mobile
eas update --channel production --environment production --platform ios --message "Jira #173 Phase 4 <APPROVED_SHA>"
```

## Rollback

Stop and inspect which migration committed. Prefer a forward fix. If the new app/API needs rollback, revert the OTA and API to recorded known-good versions after separate approval. The prior observed iOS group was `27aff12e-f3fd-4ec8-ad56-2ee6b794e59a`; reconfirm before use.

```sh
eas update:republish --group 27aff12e-f3fd-4ec8-ad56-2ee6b794e59a --destination-channel production --platform ios --message "Rollback Jira 173 Phase 4"
vercel rollback "$PREVIOUS_PRODUCTION_DEPLOYMENT_ID"
```

Retain preference data and schema. If removal of the new financial RPC is separately approved after the API is reverted, `rollback-financial.sql` removes that RPC only. It does not change legacy financial permissions or calculations. Reconcile migration history separately.

## Device acceptance

Verify owner/admin values against reports, manager/technician denial, workspace switching and permission revocation, preference save/cancel and conflicts, light/dark appearance, clock actions, assigned jobs, notifications and booking/completion safeguards. Android acceptance remains separate.
