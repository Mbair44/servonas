# Phase 3G.3 — Intelligent business defaults

Stacked on approved `027104c8d83b91ab0a1df1a213b2f0f2b8786b99`. Local review only.

## Discovery and design

The verified minimal provisioner already assigns Starter and serializes per user. Existing booking settings, booking availability, business timezone, rental pricing, billing settings, delivery settings and notification preferences remain canonical. The Phase 2C operations action requires explicit policy confirmations and its booking activation gate separately checks readiness. Rental pricing uses inclusive calendar dates and full-price additional days when enabled. Public rental checkout currently quotes USD. Existing onboarding_defaults holds onboarding suggestions, not live rental policies.

The new wrapper takes the existing provisioning lock and initializes settings only for a newly created minimal workspace. It does not backfill legacy workspaces. The review table stores draft suggestions, version and confirmation timestamps only. Draft saves never change canonical settings. An explicit review applies timezone/hours and optionally the confirmed deposit, with a settings fingerprint and version check. Confirmation is never carried across devices. The existing booking settings page handles other rental pricing options.

## Settings matrix

| Setting | Initial / suggestion | Effect |
|---|---|---|
| Plan | Starter $0 | Existing provisioner, 10 manual creations per billing cycle |
| Country / currency | Existing US / USD platform default | No inferred location or currency conversion; checkout remains USD |
| Timezone | UTC fallback, browser IANA suggestion | Owner reviews before canonical change |
| Hours | 08:00–20:00, seven days | Editable booking availability; public booking stays disabled |
| Rental period | One calendar day, 24-hour standard field | Multi-day disabled, full-price additional days if later enabled |
| Deposit | 0% initial, 50% suggestion | Written only after explicit confirmation |
| Balance | Due on delivery suggestion | Confirmation receipt recorded; no automatic collection or scheduler created |
| Tax, delivery, agreements | Unconfigured | No assumed tax, fees or contractual acceptance |
| Website, online booking, Stripe, SMS | Inactive | No website, payment account, subscription or external message created |
| Notifications | Internal preferences off; inbound SMS and auto-reply off | Existing outbound activation and consent controls remain separate |
| Growth / Scale | $50 / $150 monthly | Existing pricing and platform fees unchanged |

## Migration and safety

One additive migration `20261220070000_phase3g_intelligent_defaults.sql` depends on Phase 3G.1–3G.2 and existing booking, notification and workspace tables. It wraps the existing registration function, adds guarded review RPCs and a tenant RLS review table. No existing tenant data is modified. Retain the existing rollout controls. Apply only under separate production authorization.

## Validation

TypeScript passed. Four focused Node tests passed. The embedded PostgreSQL fixture passed 26 assertions covering migration execution, new/legacy provisioning, idempotent retries, cross-tenant rejection, draft versions, explicit deposit confirmation, stale fingerprints, disabled booking/SMS and no website creation. This is a single-session, reduced-schema fixture. The native concurrent provisioning harness could not initialize PostgreSQL because shared memory allocation failed (`shmget`). Run `bash scripts/test-phase3g3-postgres.sh` with a working PostgreSQL 16 installation and `PG_BIN` set to its bin directory. Native concurrency, full schema rehearsal and live authentication remain Phase 3G.7 gates. No external services were contacted.

Desktop and mobile screenshots use local component fixtures: [desktop](screenshots/desktop.png), [mobile](screenshots/mobile.png). GO for local owner review; production remains out of scope.
