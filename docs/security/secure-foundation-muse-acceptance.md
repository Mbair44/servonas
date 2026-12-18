# Secure foundation Muse acceptance

Use a local disposable Supabase stack and two verified test accounts in separate
tenants. Use desktop and mobile widths. Never run mutations against production.

1. Create an anonymous website. Confirm a preview opens using the same browser
   session. Open its URL in a separate session and confirm access is denied.
2. Claim with the matching verified email. Confirm the owner can open the
   authenticated preview and the old anonymous token cannot open it.
3. Expire a separate disposable draft in the local database. Confirm preview
   and claim are rejected. Attempt the owner's preview from the other tenant.
4. Publish a disposable site with a verified connected domain binding. Check
   apex and www routing. Unpublish, disconnect, and test a pending binding.
   Each must stop resolving, including after a previously successful request.
5. Inspect Copper State's public homepage and checkout read-only. Compare
   availability, rental dates, delivery, taxes and totals with the existing
   flow. Stop before submitting a booking or payment.
6. Exercise checkout through the final review with a disposable tenant and
   Stripe test mode or a stub. Verify no real charge or production booking.
7. Record screenshots and pass/fail per scenario without tokens or customer data.
