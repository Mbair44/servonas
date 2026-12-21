# JIRA #152 acceptance review

Baseline `79d136208794967506a2dee020c4e9124a763057` from fetched main.

The original Jira issue text and its numbered criteria were unavailable. The 14 rows below are a proposed mapping of the supplied requirements, pending comparison with the original issue.

| # | Requirement | Automated evidence | Remaining acceptance |
|---|---|---|---|
| 1 | Direct completion | Existing canonical workflow and mobile workflow tests | Web and device confirmation |
| 2 | Edit completion | Edit completion tests and schedule regression | Web edit on a historical rental |
| 3 | Business hours | Closed-business lookup regression | Web outside-hours completion |
| 4 | Historical notice and blackouts | Unchanged schedule skips all availability queries | Web historical job under current rules |
| 5 | Rescheduling | Changed schedule still checks availability | Web real reschedule and blackout |
| 6 | Assignment changes | Tenant-scoped lookup regression | Web reassignment |
| 7 | Owner and admin | Workflow policy and custody SQL fixtures | Web role checks |
| 8 | Manager and employee | Existing assignment and role guards in custody SQL fixture | Assigned employee on iOS and Android |
| 9 | Configurable enforcement | Workflow policy and SQL fixtures | Verify enabled and disabled settings |
| 10 | Equipment verification | Web edit and mobile rental completion tests | Verify quantities on web and devices |
| 11 | Missing or damaged equipment | Custody SQL and mobile exception tests | Verify reserved inventory and office resolution |
| 12 | Authorized collection and deferral | Payment claim and receipt SQL fixtures | Test-mode provider success and deferral |
| 13 | Decline, replay and scheduled collection | Payment coordination SQL and collection regression tests | Provider decline and concurrent attempts in test environment |
| 14 | Tenant isolation and financial history | Tenant custody SQL, payment authorization SQL, existing snapshot protections | Confirm historical totals, tax and ledger in staging |

The SQL tests use an isolated in-process PostgreSQL fixture. They do not establish production migration state or real concurrent provider behavior. No production jobs or payment providers were touched.

Only web server code and shared server scheduling code changed. No mobile bundle or native changes are needed for this fix. Release requires an approved web deployment through the normal process. Physical-device acceptance remains open for the existing mobile workflow. Confirm deployed migration state and production acceptance separately.
