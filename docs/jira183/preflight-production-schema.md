# Production schema metadata comparison

Read-only catalog inspection of the connected project identified in repository configuration. No business records were read and no migrations were applied. Project identity should be independently confirmed before release.

The migration history contains 46 entries. Of these, 45 match a repository filename by name, six also match the version, and 39 have different version identifiers. One has no exact name match. This is a name comparison, not a checksum or proof of equivalent SQL. Do not run a blanket migration push.

| Applied version | Recorded name | Repository filename match |
|---|---|---|
| 20261216030505 | jira104_144_power_configuration | 20261215000200_jira104_144_power_configuration.sql |
| 20261216030638 | jira104_144_shared_resource_check | 20261215000300_jira104_144_shared_resource_check.sql |
| 20261216030641 | jira104_144_mixed_accessories | 20261215000400_jira104_144_mixed_accessories.sql |
| 20261216030644 | jira104_144_amendment_electrical | 20261215000500_jira104_144_amendment_electrical.sql |
| 20261216030647 | jira104_144_legacy_bundle_accessories | 20261215000600_jira104_144_legacy_bundle_accessories.sql |
| 20261216045320 | jira39_unpaid_setup_commit | 20261215000600_jira39_unpaid_setup_commit.sql |
| 20261216055143 | jira8_tax_classification_catalog | 20261215000700_jira8_tax_classification_catalog.sql |
| 20261216105842 | business_notifications | 20260902000300_business_notifications.sql |
| 20261218161629 | align_rental_return_availability | 20261218161629_align_rental_return_availability.sql |
| 20261218174312 | p0_unpaid_booking_checkout_collectible_cap_hotfix | Unmatched — reconcile manually |
| 20261218214447 | booking_payment_push | 20261218212856_booking_payment_push.sql |
| 20261218231435 | secure_website_draft_claim | 20261218000100_secure_website_draft_claim.sql |
| 20261218231451 | atomic_website_first_provisioning | 20261218000200_atomic_website_first_provisioning.sql |
| 20261219002953 | phase2b_verified_onboarding | 20261218042106_phase2b_verified_onboarding.sql |
| 20261219003009 | phase2c_rental_activation | 20261218140146_phase2c_rental_activation.sql |
| 20261219003025 | phase2d_website_launch | 20261218150100_phase2d_website_launch.sql |
| 20261219163906 | launch_entitlement_invitation_security | 20261219142748_launch_entitlement_invitation_security.sql |
| 20261219190008 | secure_self_service_provisioning | 20261219172426_secure_self_service_provisioning.sql |
| 20261219230843 | configurable_job_workflow | 20261219223745_configurable_job_workflow.sql |
| 20261220051440 | website_builder_foundation | 20261219210000_website_builder_foundation.sql |
| 20261220051454 | website_visual_editor | 20261219235214_website_visual_editor.sql |
| 20261220051505 | website_visual_publishing | 20261220010644_website_visual_publishing.sql |
| 20261220051516 | website_visual_public_renderer | 20261220032758_website_visual_public_renderer.sql |
| 20261220150031 | phase3g_minimal_registration | 20261220050000_phase3g_minimal_registration.sql |
| 20261220150059 | phase3g_personalized_setup | 20261220060000_phase3g_personalized_setup.sql |
| 20261220150104 | phase3g_intelligent_defaults | 20261220070000_phase3g_intelligent_defaults.sql |
| 20261220150122 | phase3g_stripe_connect | 20261220080000_phase3g_stripe_connect.sql |
| 20261220150128 | phase3g_dashboard_readiness | 20261220090000_phase3g_dashboard_readiness.sql |
| 20261220150145 | phase3g_onboarding_support | 20261220140027_phase3g_onboarding_support.sql |
| 20261220175332 | phase3g8_registration_guard | 20261220153038_phase3g8_registration_guard.sql |
| 20261220211428 | rental_deposit_checkout_attempts | 20261220175833_rental_deposit_checkout_attempts.sql |
| 20261221033542 | jira173_dashboard_preferences | 20261220190000_jira173_dashboard_preferences.sql |
| 20261221033554 | jira173_financial_dashboard | 20261220234024_jira173_financial_dashboard.sql |
| 20261221120429 | booking_communication_receipt_dedupe | 20261221114427_booking_communication_receipt_dedupe.sql |
| 20261221200309 | jira173_operation_scoped_rental_return | 20261221174826_jira173_operation_scoped_rental_return.sql |
| 20261222004042 | jira173_assignment_request_guard | 20261221235746_jira173_assignment_request_guard.sql |
| 20261222014746 | sms_persistence_reconciliation | 20261221220504_sms_persistence_reconciliation.sql |
| 20261222015454 | jira173_customer_messaging_access_control | 20261221235928_jira173_customer_messaging_access_control.sql |
| 20261223160431 | package_preserving_rental_amendment | 20261223160431_package_preserving_rental_amendment.sql |
| 20261223160438 | jira136_web_rental_editor | 20261223160438_jira136_web_rental_editor.sql |
| 20261223160444 | jira136_standalone_booking_support | 20261223160444_jira136_standalone_booking_support.sql |
| 20261223163024 | jira136_acceptance_service_role_insert | 20261223163024_jira136_acceptance_service_role_insert.sql |
| 20261223174108 | jira136_payment_reauthorization | 20261223165039_jira136_payment_reauthorization.sql |
| 20261223183131 | jira136_taxable_removal_before_recognition | 20261223183131_jira136_taxable_removal_before_recognition.sql |
| 20261223190034 | jira136_confirmation_conflict_fix | 20261223184053_jira136_confirmation_conflict_fix.sql |
| 20261224171619 | reconcile_mixed_checkout_deposit_allocation | 20261224161124_reconcile_mixed_checkout_deposit_allocation.sql |

## Candidate prerequisites

Catalog metadata confirmed the existing payment and attempt tenant/id uniqueness, webhook provider/event uniqueness, booking financial lock, workspace role helper and payment reconciliation trigger. Candidate tables and functions are not yet present. The candidate introduces webhook lease columns and replaces the booking reconciliation function. Existing payment and booking trigger interactions require rehearsal against a production-equivalent schema.

The three candidate migrations are absent from the recorded history. Before applying them, compare exact function definitions, grants, triggers, extensions, column types and constraints against a sanitized production-schema clone. Check conflicting object names and data-dependent constraints. The local full-history fixture is not an exact production clone.
