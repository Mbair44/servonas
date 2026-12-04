# Rental Inventory Phase 2 release readiness

**Phase 2 not ready, with specific release blockers.**

Phase 2 provides product and package administration, package lifecycle and
presentation settings, optional package images, read-only availability, and
inventory and package revenue recovery. Customer-facing sales remain Phase 3 work.

## Release gates

- **Resolved in Phase 2F.1 — package writes could partially commit.** Package
  mutations now run in one PostgreSQL RPC, including the idempotency receipt.
  The RPC serializes operations on the same package using its parent row lock.
  The editor supplies the last observed revision to reject stale updates.
  Disposable tests inject child-write and late failures and use independent
  connections to verify edit/edit, edit/publish, and edit/archive outcomes.
- **P0 — full-schema approval is pending.** Both pending migrations ran in
  disposable PostgreSQL fixtures with selected schema dependencies. The full
  application schema, production-equivalent RLS roles, historical data shape,
  and payment reconciliation still require a sanitized-schema test.
- **P1 — authenticated runtime coverage is pending.** This workspace had no
  verified isolated Supabase Auth, PostgREST and Storage stack. Package CRUD,
  availability, image uploads, screenshots, and desktop/mobile browser behavior
  still require that environment. The compact editor preserves complex legacy
  package structures by disabling its details save for those packages.
  Tab navigation still remounts the list, which resets its in-memory filters.
- **P2 — media cleanup.** Package image removal and replacement detach references.
  Abandoned uploads remain in storage. The gallery cleanup worker checks package
  references and retries if that check fails. Before implementing age-based
  cleanup, add reference-aware validation for all consumers and exercise
  concurrent attachment and deletion in isolated storage.
- **P3 — public catalog and package checkout.** Customer discovery, mixed-cart
  package handling, seating upsells, furniture delivery and setup rules, and
  public tracking remain Phase 3 or later.

## Reproduce validation

```sh
pnpm exec tsc --noEmit
pnpm --filter @servonas/shared typecheck
pnpm mobile:typecheck
pnpm build
TEST_RENTAL_RECOVERY=1 bash scripts/test-assisted-rental-booking-v2.sh
TEST_RENTAL_RECOVERY=1 TEST_RENTAL_PACKAGE_TRANSACTIONS=1 bash scripts/test-assisted-rental-booking-v2.sh
PGLITE_TEST_ROOT=/absolute/path/to/node_modules/@electric-sql/pglite node --test tests/rentalEquipmentProfitabilityDatabase.test.ts
node --test tests/rentalInventorySorting.test.ts tests/rentalImageStorageSafety.test.ts tests/cronAuth.test.ts
git diff --check
```

The PostgreSQL harness uses a temporary cluster. With the reporting option it
loads the original bundle migration before 00600, checks an existing published
package's defaults and image/order writes, then exercises 00700 in a separate
reporting fixture. These fixtures are narrower than an application clone.
The older equipment profitability test requires PGlite and skips when its path
is unset. It passed with an isolated temporary installation.

The public catalog assertion expects a particular JSX opening tag. The cron
assertion expects an inline bearer-secret comparison, while the route calls a
common fail-closed guard. Both failed identically in an untouched archive of
HEAD. Behavioral cron tests passed for missing, invalid and correct secrets.
The separate mocked checkout-tax suite also failed nine cases before reaching
checkout. Its mock dependency map lacks the existing Thanksgiving offer
module. The checkout route and that test match HEAD.

Root, shared and mobile type checks and the production build passed.
The focused suite passed 63 tests, including the formerly skipped PGlite test.
The native reservation harness passed 38 assertions with additional package
defaults, presentation persistence and reporting fixture checks.

## Deployment and recovery sequence

1. Resolve the release gates. Restore a sanitized, schema-complete backup into
   a disposable environment with fresh credentials and synthetic users in two
   tenants. Disable external integrations and payment credentials.
2. Apply 00600, 00700, then 00800 to that database. Compare existing package
   records before and after. Exercise RPCs through authenticated PostgREST as
   owner, manager, technician and another tenant. Compare report totals with
   original payment and reservation records.
3. Connect the app to the isolated Auth and Storage environment. Exercise
   package create, edit, duplicate, publish, unpublish and archive. Verify the
   legacy URL, back/forward, deep links, unsaved edits and localized saves.
   Capture the two tabs, drawer, pricing, image controls, availability,
   economics and inventory widget at desktop and mobile widths.
4. Upload images as the fixture owner and verify both storage variants, tenant
   rejection, replacement, removal, and duplication. Reproduce a failed image
   save after a successful draft create and retry with the same package ID.
   For availability, seed shared resources, overlapping reservations, live and
   expired holds, maintenance and nonzero buffers. Compare counts before/after
   each preview to confirm it writes no bookings or holds.
5. After acceptance and explicit authorization, snapshot the target schema,
   pause package administration, apply the migrations in the same order, then
   deploy the application and reopen package administration. The old editor
   cannot write through authenticated table grants once 00800 is applied.
   If rolling back to the old application, keep package writes paused. Keep additive image,
   visibility and ordering data intact. Do not drop columns to recover from an
   application rollback. If the new report must be withdrawn, revert dependent
   app code before changing its function. Monitor report errors and cleanup jobs.

Collected rental revenue is a proportional attribution of net booking
collections to the rental portion of the discounted booking total. When
payment or refund records lack rental-item settlement splits, this is an
estimate, including deposits or partial payments and mixed charge types.
Legacy bookings missing booking-level collection records may be understated.
Stock-group edits change current investment and planning estimates while
booking-time component and pricing snapshots retain historical values.

### Package transaction contract

00800 depends on the existing bundle tables and column migration 00600.
It adds a security-invoker RPC callable only by `service_role`. The server
action checks workspace owner/admin access before deriving the tenant and actor
from the authenticated session. Tenant-scoped queries and in-transaction
component checks reject foreign packages and inactive or foreign equipment.
Existing read policies remain in place. Direct package DML grants for browser
roles are revoked so those roles cannot sidestep the package lock.

The transaction takes a tenant/request advisory lock before any parent-row
lock. Save, duplicate, lifecycle, and presentation requests acquire the same
parent lock. A stale revision conflicts instead of silently overwriting a
newer edit. Older callers without a revision still serialize and must meet
the locked lifecycle rules. The request receipt commits with all package
rows. Reusing its key with the same actor, operation and payload returns the
original result. Reusing it for different data fails. The editor retains
creation and duplication keys across retries. Receipt retention is currently
indefinite. The image upload itself remains separate from database writes.

Phase 2F.1 validation passed in native PostgreSQL using the real bundle and
package administration migrations on the disposable harness schema. Tests
covered injected child-write and receipt-write rollback for create, replace,
and duplicate, same-key concurrent duplication, stale competing edits,
edit/publish in both orders, edit/archive, inactive and foreign components,
browser-role denial, and unchanged historical booking snapshots. The
reservation harness, reporting fixture, 67 automated regression checks,
root/shared type checks, and production build passed. Full-schema and
authenticated browser/storage release gates remain open.

## Copper State Bounce launch checklist

- Confirm actual physical quantities and acquisition costs. Set up the 6-foot
  folding table at **$10** and white folding chair at **$2.50** per unit. Enable
  quantity selection, categorize them, and verify physical inventory mapping.
- Configure these drafts using the same physical table and chair records.
  Keep visibility and upsell disabled. Confirm weekday and weekend pricing,
  component counts, photos, and availability with the tenant before publication.

| Package | Tables | Chairs | Price |
| --- | ---: | ---: | ---: |
| Seating for 6 | 1 | 6 | $23 |
| Seating for 12 | 2 | 12 | $45 |
| Seating for 18 | 3 | 18 | $68 |
| Seating for 24 | 4 | 24 | $90 |
| Seating for 30 | 5 | 30 | $110 |
| Seating for 48 | 8 | 48 | $175 |
| Seating for 60 | 10 | 60 | $220 |

Before enabling online sales, complete and validate Phase 3 catalog, cart and
upsell integration, including shared capacity enforcement at checkout and the
tenant's applicable rental, delivery and payment rules.
