# Issue #101 CI restoration baseline

## Environment

- Branch: `codex/issue-101-comprehensive-ci`
- Base: `origin/main` at `52f02d23`
- Node: `24.22.3`
- pnpm: `10.28.2`
- Install: `CI=true pnpm install --frozen-lockfile` (passed)

## Full-suite comparison

The identical `pnpm test` command was run on current `origin/main` and the active
`codex/issue-99-financial-consistency` worktree.

| Baseline | Tests | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: | ---: |
| `origin/main` | 2,168 | 2,085 | 73 | 10 |
| #99 financial branch | 2,168 | 2,089 | 69 | 10 |

The historical CI result (2,150 / 2,066 / 74 / 10) is therefore stale relative
to the current test corpus.

## Failure classification

The baseline failures fall into these groups:

- **Stale source-code assertions / test-runner contract drift (majority):**
  tests match exact compact source snippets, whitespace, import order, legacy
  route text, or old component markup. The implementations are present but have
  been refactored or minified. These must be converted to behavior-level tests or
  whitespace-tolerant structural checks; they must not be “fixed” by weakening
  application safeguards.
- **Outdated fixture/mocking (confirmed):** mobile rental recovery supplies an
  empty quote without the authoritative `taxSnapshot` now required by the
  booking contract; confirmation SMS harnesses do not mock the newly shared
  `rentalBookingPresentation` dependency. These are test-contract updates, not
  production bypasses.
- **Module-resolution/test harness drift (confirmed):** at least one dynamic
  contract test rejects the current `@/lib/rentalBookingPresentation` import and
  one mixed-checkout harness rejects the current `setupCheckoutGate` dependency.
- **Potential functional regressions requiring targeted review:** marketing
  attribution/economics numeric expectations, rental availability error
  presentation, completion billing, and a small number of assisted-booking
  runtime paths. These remain failures until their behavioral contracts are
  independently verified.

No failure was accepted as harmless solely because it was present historically.

## Green safeguards

- Critical booking release gate: **37/37 passed**, including the PostgreSQL
  transaction harness (38 assertions).
- Rental setup authorization/RLS harness: **passed**.
- TypeScript: **passed**.
- Lint: **passed** with 52 existing warnings and no errors.
- `git diff --check`: **passed**.

## Current disposition

This document records the authoritative baseline and prevents conflating stale
source contracts with financial or authorization regressions. The branch is not
merge-ready while the full suite still has 73 failures; no production or merge
operation is authorized by this ticket.
