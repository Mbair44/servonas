# Consolidated validation result

The [single authorized CI run](https://github.com/Mbair44/servonas/actions/runs/50327843216) ran commit `31094de5bd9294948f37ea400acfcbce50b0ab25`, based on the reviewed Phase 2D commit `6d9cef85512606f339b8ce0dae804173d4987361`.

The full disposable migration reset completed. Phase 1 logged 41 assertions. The Phase 2 SQL harness completed 21 additional recorded assertions before failing. Independent sessions had already verified duplicate provisioning and rental retries, distinct tenant creation and a single winner for a conflicting hostname. The harness did not finish its final assertion count.

The failure occurred in `phase2c_save_operations`. Its query referenced `business_id` and `active` on the reconstructed legacy `rental_agreements` table, which does not have those columns. The local correction checks the tenant's existing website waiver text, which the checkout already reads. The external website journey can explicitly select no agreement. The Phase 2C migration is still an unapplied candidate migration.

TypeScript, focused lint and 27 regression tests passed on the published validation commit. The unchanged main baseline passed 18 shared regression tests. The local correction passed TypeScript, focused lint and the same 27 tests, including embedded SQL checks. Local native PostgreSQL initialization failed at the operating system shared-memory call, and Docker was unavailable.

Authenticated browser acceptance never started because the native SQL step failed first. Google OAuth and Stripe require external test configuration. No Vercel deployments were recorded for the published validation branch. No production migrations or changes were made.

The corrected branch is local. A new native run and authenticated browser execution require owner authorization. Keep the release on hold until those checks pass.
