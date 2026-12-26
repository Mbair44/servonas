# Jira 183 native device acceptance

Use an owner-approved development build and synthetic sandbox tenant. Do not
trigger an EAS build, OTA update or production notification for this checklist.

1. Sign in as the synthetic owner and administrator on iOS and Android.
   Confirm the financial dashboard opens Payment failures and shows the
   authoritative balance and a separate uncertain collection section.
2. Open a failed booking from the list. Confirm the booking detail and its
   payment state match the web view and the completed job remains completed.
3. Use an approved test device and Expo sandbox delivery only after separate
   delivery authorization. Verify foreground, background and cold-start
   navigation to the correct workspace and booking. Repeat the same event and
   verify no second notification.
4. Switch workspaces and accounts. Verify a former administrator, manager and
   technician cannot load financial details or open another tenant's booking.
   Verify the financial screen clears on background and rechecks on return.
5. Complete a synthetic test-mode payment. Refresh both clients and verify
   the active failure disappears, the job is paid and history remains.
6. Record device, OS, build SHA, test identity, observed results and evidence
   without recording tokens, card data or secure booking links. Device delivery
   and navigation remain owner acceptance gates.
