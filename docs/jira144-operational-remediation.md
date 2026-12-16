# Jira #144 operational remediation

Job 137 / booking 119 has one accepted Mega listing and two distinct physical
resources. Both match configured requirements. There is no duplicate ledger
key or package selection. The owner must confirm whether the secondary Mega
Rush mapping is intentional. No mapping or ledger enforcement is changed.

The employee view now separates accepted listings from physical requirements.
Legacy electrical fallback uses the booked listing's two outlets and the
customer's power answer; it does not infer device loads or generator capacity.

The proposed migration synchronizes the legacy coverage flag with approval,
refreshes accepted snapshots for job-linked generator changes and specification
changes, and updates only unstarted queued reminders within the booking tenant.
It retains prior snapshots and sent communications. Existing #153 guards remain
in place. Review the migration and deploy it before the application through
the normal authorized process.

## Local validation

Targeted Node tests: 29 passed, 0 failed. Includes disposable PGlite migration
behavior, manifest quantities, package expansion, approval, reminders and
authorization helpers. Full TypeScript validation passed. Local Next production
build passed with existing CSS/lint warnings. The build was repeated after the
last application edit; subsequent edits affected SQL and tests only.

Native multi-session #153 concurrency and full-schema rehearsal remain pending
as documented in docs/jira144-153-validation.md. No production SQL was run.
