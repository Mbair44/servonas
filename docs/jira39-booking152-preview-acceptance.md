# Booking #152 setup preview acceptance

Use an owner or administrator account in Copper State Bounce. Do not save a proposal, record acceptance, commit an amendment, or change the booking. The **Preview setup change** action calls the read-only proposal path; it does not persist a revision or change booking #152. Automatic tax may request a Stripe Tax calculation, but no tax transaction or payment is recorded.

1. Open booking #152 and confirm four tables, 24 chairs, no accepted setup, and the saved $100 booking total. Confirm the visible setup rates are $3 per table and $0.50 per chair, with a $15 minimum once per booking.
2. Select **Tables** only and preview. The setup fee must change from $0 to $15 before applicable tax. Note the displayed old and new tax, booking total, amount paid, and remaining balance.
3. Select **Chairs** only and preview. The setup fee must change from $0 to $15 before applicable tax.
4. Select **Tables** and **Chairs** and preview. The setup fee must change from $0 to $24 before applicable tax ($12 tables plus $12 chairs, above the $15 minimum).
5. Verify that each preview leaves the booking, invoice, payments, amendment revisions, and activity history unchanged. Do not proceed to **Save proposal**.

If Stripe Tax rejects any preview, capture the safe error and calculation context for Jira #8. Do not substitute zero or manual tax. The three financial execution gates must remain false.
