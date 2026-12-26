# Jira 183 Stripe sandbox runbook

Matthew designated the payment-ready connected test account ending `k1V4SN`
as the reusable synthetic rental business. The account is distinct from the
platform billing account. The full identifier and credentials stay outside Git.

## Local association

The disposable PostgreSQL fixture in `tests/fixtures/jira183_stripe_tenant.sql`
associates the approved connected account with business
`00000000-0000-0000-0000-000000000001`, named `Jira 183 Synthetic Rental`.
The fixture is loaded into an isolated test database and removed with that
database at teardown. It creates no production tenant association and does
not modify Stripe account metadata. The hosted test uses synthetic customer,
booking and completed-job records.

## Provisioning

Obtain explicit authorization for the source file and connected test account
before reuse. Use a local approved environment file containing
`STRIPE_SECRET_KEY` and `STRIPE_SERVONAS_BILLING_MODE=test`. Never commit,
copy into a tracked file, print, or shell-source its contents.

From the isolated Jira worktree, with local dependencies, PostgreSQL 16 and
Chrome available, run the verification command with the approved source path.

```sh
python3 scripts/run-jira183-approved-stripe-sandbox.py --authorized-source /path/to/approved/test-config.env
```

The launcher reads only the two named variables, requires a test key and test
mode, verifies Stripe balance mode, uniquely matches the designated account,
checks payment readiness and connected-account test balance, and rejects the
platform account. Verification makes read-only Stripe requests. The launcher
passes credentials only to the test subprocess environment and does not
persist them in Git or print their values. Network access and source-file
access remain subject to the environment's approval controls.

## Authorized payment tests

These commands create Stripe **test-mode** objects. Obtain authorization before
running them, including authorization for the source and network access.

```sh
python3 scripts/run-jira183-approved-stripe-sandbox.py --authorized-source /path/to/approved/test-config.env --run-authorized-test-payments --classification
python3 scripts/run-jira183-approved-stripe-sandbox.py --authorized-source /path/to/approved/test-config.env --run-authorized-test-payments
python3 scripts/run-jira183-approved-stripe-sandbox.py --authorized-source /path/to/approved/test-config.env --run-authorized-test-payments --hosted-checkout
```

The hosted test creates a fresh synthetic decline and hosted Checkout payment,
uses local signed webhook requests, and checks reconciliation and replay.
Repeated runs can create additional test payments. To validate the latest
already-paid synthetic session without submitting a new payment, append
`--resume-paid-checkout` to the hosted command. This reconstructs the prior
failure in a fresh local fixture. It does not establish a new end-to-end
provider lifecycle.

For future tickets, obtain owner approval for the account and scope, then
adapt the isolated tenant mapping and launcher checks in that ticket's test
harness. Never reuse a production tenant or infer account suitability from
its name. Do not enable email, SMS, production webhooks or production database
connections. Keep payment evidence free of secrets and secure booking links.
