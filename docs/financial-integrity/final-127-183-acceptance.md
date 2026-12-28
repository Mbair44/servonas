# Final #127 and #183 local acceptance evidence

## #127

The workspace layout revalidates financial access on navigation, focus, page restoration and every five seconds while visible. A downgrade hides the cached workspace until a server refresh completes. Workspace navigation shares that decision. The account menu rechecks permissions when opened and while open. Financial help and settings are gated, and payment/tax settings actions require server-side financial authorization.

The disposable PostgreSQL fixture exercises the same authenticated manager identity before grant, after grant and after revocation. The financial authorization function returns false immediately after revocation; a different tenant is denied and the permission table is not directly readable. This is database-contract evidence, not an authenticated production HTTP test. Previously downloaded browser data cannot be recalled. An idle visible tab can retain rendered content for up to the polling interval plus request time.

## #183

From the repository root, with the existing locked dependencies installed, run

```sh
node --import tsx scripts/test-final-financial-acceptance.ts
```

The disposable in-memory PostgreSQL fixture runs the existing incident and notification SQL and the real dispatch and consent logic. It creates two incidents and three delivery rows. Mock push accepts two submissions. Opted-out SMS is suppressed; an independent synthetic opt-in scenario submits one mock SMS. Replaying the dispatch claims no additional rows. A recipient whose role was revoked is no longer eligible. The fixture prohibits external fetches. Provider acceptance is simulated and does not establish actual Twilio or Expo delivery.

The focused access-boundary, navigation, financial notification visibility, payment indicator, failure delivery and production contract tests passed 19/19. Web and mobile TypeScript checks passed. No native files were changed.

## Separate findings

Rental Inventory's generic migration warning can be triggered by a query error. Production catalog inspection shows that authenticated sessions cannot select several columns explicitly requested by the inventory page, including daily_price_cents, is_taxable and tax_code. The page selects them directly. This establishes a schema-permission/query mismatch even for an authorized owner session; the exact failing browser response was not captured. Assign to Rental Inventory with security review. Use an authorized server projection and preserve column restrictions. Do not widen grants or rerun migrations on the strength of the banner.

The matching Greymar booking is expired, has a balance, and has no saved payment method, scheduled charge or authorization record in the inspected data. The authorization policy accepts current confirmed/paid bookings and rejects expired or changed requests. This supports the restriction for this record; no failed payment or recovery attempt is established. Assign any request to support expired bookings to #136/product policy review. #183 applies if a definitive payment failure is established. No booking or payment was changed.

## Acceptance and closure

For #127, have Muse verify the corrected web navigation, settings, and revocation in an existing session after an approved release. Check direct API denial and retained owner access. Local evidence supports readiness for that retest; closure requires Matthew's approval.

For #183, local simulated eligibility, consent suppression and replay evidence passes. Actual provider delivery was not tested. If the formal acceptance matrix requires live delivery, use separately authorized test recipients and verify provider receipt; physical push display requires an enrolled device. Otherwise record the simulated evidence and obtain independent acceptance and Matthew's closure approval. No live communications were sent.

## Release review

No new SQL migrations or native changes are included. The existing financial authorization and notification migrations must remain installed. Merge and production deployment require separate approval. The branch is explicitly excluded from Vercel Git deployments.

Ownership for separate follow-up
- Rental Inventory owns the catalog query/column permission mismatch. Preserve the security restrictions when correcting the authorized projection.
- Jira #136 owns Greymar expired-booking authorization policy review. Do not reopen collection or reuse expired authorization.

Focused production retest after an approved release
- #127: verify owner access and restricted manager/employee navigation, settings and financial help. Revoke financial access in a controlled test account, verify the next API request is denied and the visible UI clears within the accepted five-second interval. Preserve operational indicators and independent cash/check permissions.
- #183: review simulated incident creation, recipient authorization, consent suppression and replay evidence. Confirm existing historical recovered and quarantined classifications remain unchanged. Live provider delivery requires separately approved test recipients and authorization.

Main now also includes #1261, which can revive eligible expired assisted bookings with existing links and inventory/payment checks. This does not grant automatic payment authorization or establish Greymar's eligibility. Review that existing path before proposing any policy change. Its migration is inherited from main and is outside this PR.
