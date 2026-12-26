# Database lint preflight triage

Prior completed disposable full-chain scan checked 658 public PL/pgSQL functions and reported 26 errors, 40 warnings and zero skipped. The scanner only recorded error details and the warning count. Warnings require a verbose rerun for individual assessment. Candidate-specific lint passed in that rehearsal before the notification migration. The latest full-chain outcome is recorded in the [readiness report](final-pre-release-readiness.md).

The SQLSTATE is a static checker finding. Inspect the referenced statement and actual trigger row type before deciding whether it is reachable. Missing relations or columns may indicate deferred SQL, a shared trigger checked against an incompatible row type, or a real runtime defect. Financial and tenant-adjacent findings require behavioral confirmation. No findings have been waived.

| Function | Relation | SQLSTATE | Review area |
|---|---|---|---|
| `audit_route_endpoint_change()` | `business_route_endpoint_defaults` | 42703 | Tenant / operational adjacent |
| `audit_route_endpoint_change()` | `technician_route_endpoint_overrides` | 42703 | Tenant / operational adjacent |
| `preview_employee_import_rollback(uuid)` | `-` | 42P01 | Outside direct #183 path |
| `rollback_employee_import(uuid,integer)` | `-` | 42P01 | Outside direct #183 path |
| `create_public_booking_quantities(jsonb,date,text,text,text,text,time without time zone,time without time zone,text,text,text,text)` | `-` | 42P01 | Financial / inventory adjacent |
| `add_rental_items_to_booking(uuid,uuid,jsonb,integer,jsonb,text,text,uuid)` | `-` | 42P01 | Financial / inventory adjacent |
| `create_booking_item_amendment_hold(uuid,uuid,jsonb,jsonb,jsonb,jsonb,integer,text,timestamp with time zone)` | `-` | 42P01 | Financial / inventory adjacent |
| `protect_booking_tax_snapshot()` | `booking_items` | 42703 | Financial / inventory adjacent |
| `create_assisted_rental_booking(uuid,uuid,jsonb,jsonb)` | `-` | 42P01 | Financial / inventory adjacent |
| `capture_rental_profitability_transition()` | `jobs` | 42703 | Financial / inventory adjacent |
| `prevent_captured_rental_inventory_mutation()` | `booking_items` | 42703 | Financial / inventory adjacent |
| `capture_booking_sms_history()` | `job_communication_events` | 42703 | Messaging / booking adjacent |
| `capture_booking_sms_history()` | `sms_messages` | 42703 | Messaging / booking adjacent |
| `save_job_addon(uuid,uuid,uuid,uuid,text,text,integer,bigint,boolean)` | `-` | 42P10 | Financial / inventory adjacent |
| `remove_job_addon(uuid,uuid,uuid)` | `-` | 428C9 | Financial / inventory adjacent |
| `create_public_booking_with_customer_addons(jsonb,date,date,text,text,text,text,time without time zone,time without time zone,text,text,text,text,jsonb,integer,uuid)` | `-` | 42P01 | Financial / inventory adjacent |
| `validate_google_review_tenant_links()` | `google_review_customer_matches` | 42703 | Tenant / operational adjacent |
| `validate_google_review_tenant_links()` | `customer_review_overrides` | 42703 | Tenant / operational adjacent |
| `add_public_themed_banners_to_booking(uuid,jsonb,uuid)` | `-` | 42P01 | Messaging / booking adjacent |
| `hire_recruiting_applicant(uuid,uuid,text,text,date,text,integer,text,uuid,text)` | `-` | 42702 | Outside direct #183 path |
| `allocate_timed_rental_booking(uuid,jsonb,date,date,text,text,text,text,time without time zone,time without time zone,text,text,text,text)` | `-` | 42P01 | Financial / inventory adjacent |
| `prevent_booking_amendment_evidence_mutation()` | `booking_amendment_acceptances` | 42703 | Financial / inventory adjacent |
| `prevent_booking_amendment_evidence_mutation()` | `booking_amendment_recovery_claims` | 42703 | Financial / inventory adjacent |
| `prevent_booking_amendment_evidence_mutation()` | `booking_amendment_revision_events` | 42703 | Financial / inventory adjacent |
| `validate_booking_amendment_inventory()` | `booking_amendment_financial_adjustments` | 42703 | Financial / inventory adjacent |
| `check_rental_power_profile_tenant()` | `rental_power_profiles` | 42703 | Tenant / operational adjacent |

## Review priorities

* Verify booking amendment inventory and evidence mutation triggers across each attached table. Check tenant predicates and test payment recovery racing an amendment.
* Verify tax snapshot, captured inventory and profitability trigger paths with real row shapes. The #183 financial fixtures cover canonical payment and tax replay, but do not establish all legacy trigger paths.
* Review missing-relation findings in legacy booking creation functions and conflict-target errors in job add-on functions before declaring those paths safe. Check whether those overloads are active.
* Review SMS history trigger row shapes and tenant validation functions. Check grants, RLS, active membership and cross-tenant denial independently.
* Inspect the warning details on a successful full replay. Existing lint findings are not production incident evidence.
