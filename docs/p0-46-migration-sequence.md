# P0 #46 migration sequence

1. Review the PR and run the existing CI build and critical booking gate.
2. Apply supabase/migrations/20261208000100_mixed_checkout_attempt_correlation.sql
   through the normal migration pipeline. It is additive only and creates
   nullable columns plus partial unique indexes.
3. Verify the migration with:
   select column_name from information_schema.columns where table_name='mixed_checkout_payment_state' and column_name in ('checkout_attempt_id','verified_checkout_session_id','identity_token_hash');
4. Deploy the application only after the migration succeeds.
5. Perform manual browser acceptance without submitting payment.
6. If an uncertain attempt exists, use the customer-facing status action before
   allowing another submission.

The migration must precede application deployment because the submit route
fails closed when it cannot durably record the attempt correlation.
