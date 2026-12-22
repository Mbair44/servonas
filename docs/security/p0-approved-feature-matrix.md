# P0 authoritative feature assignments

The application authority is `lib/entitlements/catalog.ts`; database write
guards use the effective entitlement resolver and the approved feature rules in
`20261222000100_p0_approved_tier_assignments.sql`. Role, tenant membership,
provider readiness and customer consent remain independent requirements.

| Capability | Starter | Growth | Scale |
|---|---|---|---|
| Manual bookings | 10 per cycle | Unlimited | Unlimited |
| Core rentals, online bookings, email | Yes | Yes | Yes |
| Website templates | Playful, Modern | Five | Five |
| Website rollback window | 5 | 25 | 100 |
| SMS/MMS and voice | No | Yes | Yes |
| Smart Upsells, fleet routing | No | Yes | Yes |
| Multiple locations, advanced reporting | No | No | Yes |
| Basic employees, invitations and permissions | Yes | Yes | Yes |
| Timekeeping | No | Yes | Yes |
| Mobile app | Yes | Yes | Yes |
| Custom roles and advanced permissions | No | No | Yes |
| CSV inventory and customer imports | Yes | Yes | Yes |
| AI-assisted imports, AI assistant | No | Yes | Yes |
| Marketing integrations | No | Yes | Yes |
| Advanced marketing analytics | No | No | Yes |

These assignments do not imply an unfinished feature is available. Inventory
CSV and AI-assisted imports have no confirmed production import surface and
are not advertised or newly implemented. Existing employee spreadsheet import
remains separately gated by `employee_import`; its public-tier assignment
requires owner approval. Existing XLSX/customer connector migration access
retains the existing `customer_migration` requirement. Do not infer access to
experimental workforce intelligence or scenario planning from the matrix.

Pilot access remains intact. Existing billing and administrative grants are
resolved separately. Published premium sites and historical revisions remain
available after downgrade; rollback is restricted to the current tier window.
Physical deletion of historical revisions is outside this policy.

## Enforcement and operational controls

- `lib/entitlements/service.ts` and `evaluate.ts` verify effective grants,
  billing state, expiry, grace and suspension. Workspace role checks remain
  separate.
- `app/app/[businessSlug]/time-clock`, `timecards`, mobile timekeeping APIs,
  and database timekeeping write triggers enforce Growth or Scale.
- Workforce role and assignment triggers protect custom roles. Existing
  system roles remain available to basic employee management.
- Google/Meta connection, OAuth callbacks, provider sync and related API
  actions require marketing integration access. Traffic Timing is Scale-only.
- `lib/assistant/access.ts` requires both entitlement and the existing
  administrator enablement flag. Provider calls additionally require an
  operator-configured `SERVONAS_AI_DAILY_REQUEST_CEILING`; absent or invalid
  values fail closed. This is an operational safety ceiling, not a commercial
  allowance or overage policy. The database reserves requests atomically.
- Marketing SMS requires distinct explicit marketing evidence. Transactional
  consent and STOP do not authorize marketing. No marketing consent capture
  flow has been approved for new automated sends.
- See `p0-feature-tier-enforcement.md` for Phase A and PR #1214 integration,
  existing messaging safeguards, and migration rollout considerations.

## Release sequence

1. Review PR #1214 and Phase A PR #1215 together with this draft. Their
   validated commits are included as dependencies in this branch.
2. Require the targeted native validation to pass against the reconciled
   candidate, including the full disposable Supabase migration chain and
   independent booking sessions.
3. Read-only verify grandfathered entitlement and sender readiness before
   release. Customer-specific production access has not been independently
   verified in this workstream.
4. Obtain owner approval for migrations and deployment. Apply the Phase A and
   messaging prerequisites, then the two Phase B migrations in timestamp
   order. Do not enable AI provider calls without an approved operational
   ceiling and existing admin enablement.
5. Verify desktop/mobile access, historical website rendering, consent and
   existing payment reconciliation. Monitor denial audits and provider
   failures. Retain existing data and do not restore unsafe grants on rollback.
