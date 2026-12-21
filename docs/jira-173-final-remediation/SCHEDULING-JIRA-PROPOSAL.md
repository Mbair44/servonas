# Proposed follow-up — Rental operation window suggestions

**Status** Proposed only. No Jira ticket created or existing schedule changed.

## Problem

The operation-generation trigger uses rental boundary timestamps. For booking #185, the Dec 25 Arizona rental spans 00:00–23:59, while the customer event is 13:00–17:00. The generated delivery suggestion is 00:00–02:00 and pickup is 21:59–23:59. Both have schedule_confirmed=false. These windows can be impractical and must remain unconfirmed.

## Proposed scope

Evaluate suggestions from the customer event date/time, the business timezone and operating hours, and separately configurable delivery lead time, pickup delay, and window duration. Use explicit rules for customer pickup, multiple days, overnight events, holidays and DST. If required inputs or a feasible window are missing, leave the suggestion unset for office review. Preserve independently assigned delivery and pickup schedules and never overwrite confirmed appointments.

## Acceptance

- Suggestions remain visibly unconfirmed until an authorized user confirms them.
- Boundary and DST tests cover local dates, operating hours, multi-day rentals, and cross-midnight events.
- Existing confirmed schedules and custody, payment and assignment restrictions remain unchanged.
- No automatic dispatch, customer messages, or historical backfill.
- Business owners approve the rule defaults and fallback behavior before implementation.
