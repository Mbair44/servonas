# Checkout integration gate

This gate is intentionally fail-closed. It requires two GitHub Actions secrets:

- STRIPE_TEST_SECRET_KEY: a Stripe test-mode secret beginning with sk_test_.
- STRIPE_TEST_CONNECTED_ACCOUNT_ID: the synthetic tenant's connected test account, beginning with acct_.

The credentials must belong to a disposable Stripe test workspace. Do not use a
production key, live connected account, customer data, or an existing payment.
The workflow never prints either value.

The hosted job runs the PostgreSQL 16 reservation/payment-state fixtures and the
checkout recovery contract suite. The next integration increment must point the
route's Supabase service client at the hosted synthetic database and exercise the
browser submit/response boundary with the same Stripe test account.
