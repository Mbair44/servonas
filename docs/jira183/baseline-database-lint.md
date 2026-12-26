# Existing database lint findings

The prior full local migration rehearsal checked 658 public functions, reporting 26 errors, 40 warnings and zero skipped. Candidate-specific function checks passed then. These findings were not compared to a clean database baseline and may include static-analysis false positives. They require separate triage. The current full-chain rerun could not access the Docker socket. The new migration passed a separate disposable PostgreSQL behavioral rehearsal.

## Reported errors

- audit_route_endpoint_change() relation business_route_endpoint_defaults SQLSTATE 42703
- audit_route_endpoint_change() relation technician_route_endpoint_overrides SQLSTATE 42703
- preview_employee_import_rollback(uuid) relation - SQLSTATE 42P01
- rollback_employee_import(uuid,integer) relation - SQLSTATE 42P01
- create_public_booking_quantities(jsonb,date,text,text,text,text,time without time zone,time without time zone,text,text,text,text) relation - SQLSTATE 42P01
- add_rental_items_to_booking(uuid,uuid,jsonb,integer,jsonb,text,text,uuid) relation - SQLSTATE 42P01
- create_booking_item_amendment_hold(uuid,uuid,jsonb,jsonb,jsonb,jsonb,integer,text,timestamp with time zone) relation - SQLSTATE 42P01
- protect_booking_tax_snapshot() relation booking_items SQLSTATE 42703
- create_assisted_rental_booking(uuid,uuid,jsonb,jsonb) relation - SQLSTATE 42P01
- capture_rental_profitability_transition() relation jobs SQLSTATE 42703
- prevent_captured_rental_inventory_mutation() relation booking_items SQLSTATE 42703
- capture_booking_sms_history() relation job_communication_events SQLSTATE 42703
- capture_booking_sms_history() relation sms_messages SQLSTATE 42703
- save_job_addon(uuid,uuid,uuid,uuid,text,text,integer,bigint,boolean) relation - SQLSTATE 42P10
- remove_job_addon(uuid,uuid,uuid) relation - SQLSTATE 428C9
- create_public_booking_with_customer_addons(jsonb,date,date,text,text,text,text,time without time zone,time without time zone,text,text,text,text,jsonb,integer,uuid) relation - SQLSTATE 42P01
- validate_google_review_tenant_links() relation google_review_customer_matches SQLSTATE 42703
- validate_google_review_tenant_links() relation customer_review_overrides SQLSTATE 42703
- add_public_themed_banners_to_booking(uuid,jsonb,uuid) relation - SQLSTATE 42P01
- hire_recruiting_applicant(uuid,uuid,text,text,date,text,integer,text,uuid,text) relation - SQLSTATE 42702
- allocate_timed_rental_booking(uuid,jsonb,date,date,text,text,text,text,time without time zone,time without time zone,text,text,text,text) relation - SQLSTATE 42P01
- prevent_booking_amendment_evidence_mutation() relation booking_amendment_acceptances SQLSTATE 42703
- prevent_booking_amendment_evidence_mutation() relation booking_amendment_recovery_claims SQLSTATE 42703
- prevent_booking_amendment_evidence_mutation() relation booking_amendment_revision_events SQLSTATE 42703
- validate_booking_amendment_inventory() relation booking_amendment_financial_adjustments SQLSTATE 42703
- check_rental_power_profile_tenant() relation rental_power_profiles SQLSTATE 42703
