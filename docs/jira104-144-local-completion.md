# Jira 104 and 144 local implementation

This candidate is unvalidated. No CI, tests, builds, lint, type checks, migrations, deployment or customer communications were executed.

## Jira 104 acceptance matrix

| Requirement | Local implementation | Acceptance evidence still required |
| --- | --- | --- |
| Furniture exclusions | Shared electrical eligibility excludes generators for nonpowered equipment; banners require inventory mappings | Furniture and incompatible inventory fixtures |
| Compatible banners | Package expansion supplies the same inventory IDs used by individual checkout; existing banner reservation RPC handles stock | Package, mixed and fixed-date checkout |
| Generator selection and finalization | Shared eligibility, priced charge lines and canonical resource locks and ledger | Payment, overlapping windows and contention |
| Changes to selections | Server rechecks mappings, dates, quantities and availability at quote and reservation | Browser cart changes and unavailable selections |
| Seasonal pricing | Existing seasonal pricing and reservation functions retained | Christmas fixed-date and additional-day acceptance |

## Jira 144 acceptance matrix

| Requirement | Local implementation | Acceptance evidence still required |
| --- | --- | --- |
| Electrical configuration | Owner, admin and manager editor and tenant policies | Role and cross-tenant integration fixture |
| Device requirements | Quantities expand across package components; optional blower classification | Powered, unknown and nonpowered cases |
| Generator assessment | Conservative capacity assessment and authorized approval | Voltage, surge and circuit limits |
| Accepted amendments | Snapshot history and accepted-status hooks; reschedule and generator changes refresh | Amendment and approval invalidation scenarios |
| Communications | Queued, unclaimed reminders refresh in place; sent and claimed messages remain untouched | Reminder fixture and delivery-worker acceptance |
| Operations | Web and assigned mobile detail views show delivery requirements and pickup collection | Web, iOS and Android acceptance |
| Descriptions | Separate public and internal fields with existing values retained | Authorized edit and public exposure checks |

## Coordination

The repository contains the shared rental reservation ledger and the existing resource allocator. The candidate extracts its capacity check into one helper used by both the allocator and generator reservations. Existing reservation insert guards continue to protect amendment holds. Mixed finalization also verifies the generator ledger snapshot. No separate generator stock table is introduced.

No Jira 153 branch or authoritative pending implementation was identifiable in the local refs. Confirm its actual ownership and schema before merging. The shared allocator change needs coordination with any pending inventory changes. Jira 39 and 127 financial paths and Jira 152, 154 and 156 workstreams require owner review before integration. No other worktree was edited.

## Migrations

The candidate contains versions 20261215000200 through 20261215000600. These are distinct in the inspected repository. Existing repository collisions include 20261209000100, 20261210000100, 20261210000600, 20261210000700 and 20261210000800. Resolve the effective deployment sequence with the respective owners before applying migrations. No migration was executed.

## Configuration after deployment

- Set each inventory item's power state, device count, blower classification, voltage, running and starting loads, and customer and internal instructions.
- Link each generator offer to physical rental inventory and enter verified running, surge and circuit specifications.
- Configure compatible inventory mappings and physical quantities for banners.
- Enter customer-facing descriptions separately from internal descriptions.
- Review existing unknown specifications and approve verified generator coverage for each applicable booking.

No tenant descriptions were changed.

## Release blockers and remaining verification

Owner authorization is required for all validation and publication. Review the existing migration version collisions, reconcile concurrent ticket ownership and verify the effective deployed schema. Exercise the authored SQL, concurrency and quote fixtures in a disposable environment, including successful and rejected payments and refunds, then complete browser and assigned-device acceptance. Coverage refresh conservatively retains office review for complex generator arrangements that cannot be proven by the amendment calculation. Historical #104 incident evidence and original acceptance findings still require Matthew's confirmation.
