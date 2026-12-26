import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=(path:string)=>readFileSync(path,'utf8');

test('critical booking release gate covers manual, public, and mobile paths',()=>{
 const manual=read('app/app/[businessSlug]/assisted-booking/actions.ts');
 const publicCheckout=read('app/api/checkout/route.ts');
 const mobilePreview=read('lib/mobileRentalPreview.ts');
 const mobileApi=read('app/api/v1/mobile/businesses/[businessId]/jobs/[jobId]/route.ts');
 const setupHotfix=read('supabase/migrations/20261204000700_harden_rental_setup_pricing_save.sql');
 const setupTest=read('scripts/test-rental-setup-authorization.sh');
 const dispatch=read('supabase/migrations/20261217000400_jira171_booking_dispatch.sql');
 const unpaidMigration=read('supabase/migrations/20261213000200_ticket39_assisted_unpaid_booking.sql');

 // Manual booking must use the tenant-scoped canonical reservation path and
 // persist authoritative tax, delivery, deposit, and payment-request inputs.
 assert.match(manual,/create_assisted_booking_with_confirmation_origin/);
 assert.match(dispatch,/create_assisted_unpaid_booking_v1/);
 assert.match(dispatch,/grant execute[\s\S]+to service_role/);
 assert.match(unpaidMigration,/create_assisted_rental_booking\(/);
 assert.match(unpaidMigration,/create_assisted_bundle_booking_v1\(/);
 assert.match(unpaidMigration,/balance_due_cents=b\.total_cents/);
 for(const field of ['taxSnapshot','delivery','deposit','requestKey','pricedLines'])assert.match(manual,new RegExp(field));
 assert.match(manual,/finalizeManualBookingAllowance/);

 // Public booking must re-check server totals and persist through the public
 // reservation RPC rather than trusting browser totals.
 assert.match(publicCheckout,/create_public_booking_quantities_timed|create_public_booking_with_customer_addons/);
 for(const field of ['taxCalculation','delivery','deposit','acceptedTotalCents'])assert.match(publicCheckout,new RegExp(field));

 // Mobile must use the server preview/availability contract and tenant-scoped
 // job mutation route; the source must retain quantity and availability checks.
 assert.match(mobilePreview,/allowQuantity|stockQuantity/);
 assert.match(mobilePreview,/previewMobileRentalQuote/);
 assert.match(mobileApi,/businessId/);

 // The Bug #39 hotfix must remain security-hardened and executable only by
 // authenticated callers; the SQL role harness must exercise non-elevated
 // authorization contexts and rollback-sensitive writes.
 assert.match(setupHotfix,/security definer/i);
 assert.match(setupHotfix,/search_path = public, pg_catalog/);
 assert.match(setupHotfix,/auth\.uid\(\) is null/);
 assert.match(setupHotfix,/has_business_role\(p_business_id, array\['owner','admin'\]\)/);
 assert.match(setupHotfix,/is_servonas_platform_admin/);
 assert.match(setupHotfix,/grant execute on function[\s\S]+to authenticated/);
 assert.match(setupTest,/set role authenticated/);
 assert.match(setupTest,/employee was authorized/);
 assert.match(setupTest,/cross-tenant user was authorized/);
 assert.match(setupTest,/concurrent/);
});
