# Jira 104 and 144 publication preparation

## Integration status

Remote main at inspection was `c40f18aeb751f874b4f3425424004c480ef3c984`. It is already the merge base and an ancestor of the candidate. No merge, rebase or conflict resolution was required.

The merged [generator checkout PR](https://github.com/Mbair44/servonas/pull/884) introduced the paid generator catalog option. It does not establish Jira 153 ownership of physical inventory. No identifiable Jira 153 branch or PR was found in remote branch names or PR search. [GitHub PR 153](https://github.com/Mbair44/servonas/pull/153) is an unrelated public-booking QA PR.

The exact dependency to confirm with the Jira 153 owner is the physical generator mapping and authoritative allocator contract. The candidate maps `rental_generator_profiles.inventory_item_id` through `rental_listing_inventory_requirements`, writes `booking_inventory_reservations` with `job_addon_id`, and shares the allocator's resource advisory locks and capacity check. Existing amendment-hold guards apply to ledger inserts. Reconcile any pending changes to `allocate_timed_rental_booking`, resource lock keys, reservation ownership, hold guards, and overlapping-window semantics before release. The migration patches the allocator definition with an asserted source anchor. No independent generator stock ledger is introduced. Ownership and compatibility with unpublished Jira 153 work remain unconfirmed.

Open PR [1097](https://github.com/Mbair44/servonas/pull/1097) also edits the booking client. Recheck that overlap if it lands before publication. Preserve the existing financial and checkout contracts when integrating it.

## Migration order

The seasonal migration `20261215000100_seasonal_furniture_offers.sql` is already on main. Candidate additions, in dependency order, are

1. `20261215000200_jira104_144_power_configuration.sql`
2. `20261215000300_jira104_144_shared_resource_check.sql`
3. `20261215000400_jira104_144_mixed_accessories.sql`
4. `20261215000500_jira104_144_amendment_electrical.sql`
5. `20261215000600_jira104_144_legacy_bundle_accessories.sql`

All candidate versions are unique against main and the inspected open PRs. Main already contains duplicate versions 20261209000100, 20261210000100, 20261210000600, 20261210000700 and 20261210000800. These involve booking amendments/timekeeping, mixed invoice/Jira 126 and Jira 39/Jira 126 respectively. Preserve existing files and reconcile the production migration history with their owners before applying anything. Production application status was not inspected.

## Production configuration

- Set each item's power state, device and blower counts, voltage, running and startup loads, and separate customer and internal instructions.
- Link the generator offer to active physical inventory with its resource mapping. Enter verified running and surge capacity, voltage, circuit amperage, surge amperage and outlets.
- Configure banner compatible inventory, active dates and physical quantity. Maintain public descriptions separately from internal catalog descriptions.
- Review unknown or insufficient coverage and approve verified sufficient coverage through an authorized owner, admin or manager.

## Manual acceptance

Jira 104

- Check furniture-only, powered, incompatible and unavailable selections on individual, package, mixed and Christmas fixed-date carts.
- Change quantities and dates. Verify selection review, itemized accessory charges, taxes, deposits and stock conflicts before confirmation.

Jira 144

- Check unknown and configured devices, generator capacity and authorization across owner, admin, manager, staff and separate tenants.
- Amend equipment, quantities, generators, dates and customer power answers. Verify historical snapshots, review status and queued reminders without duplicate or changed sent messages.
- Inspect delivery setup and pickup collection on web and assigned iOS and Android devices.

The mobile changes are JavaScript and shared schema changes. An EAS OTA is suitable only for installed binaries with the same runtime fingerprint. A changed fingerprint requires a new native build. No update or build was published.

Push readiness remains blocked pending Jira 153 ownership confirmation. Production release additionally requires migration-history reconciliation and authorized validation. No tests, builds, migrations or CI were executed.
