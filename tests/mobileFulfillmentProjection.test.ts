import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
test("mobile job details remain compatible with the distributed build",()=>{
 const route=readFileSync(new URL("../app/api/v1/mobile/businesses/[businessId]/jobs/[jobId]/route.ts",import.meta.url),"utf8");
 const screen=readFileSync(new URL("../apps/mobile/app/(protected)/jobs/[businessId]/[jobId].tsx",import.meta.url),"utf8");
 assert.doesNotMatch(route,/booking_amendment_fulfillment_revisions/);assert.doesNotMatch(route,/fulfillment:\{setupInstructions,rentalEquipment\}/);assert.doesNotMatch(screen,/data\.fulfillment/);
});
test("technician messaging access is tenant-scoped and covered by RLS",()=>{
 const auth=readFileSync(new URL("../lib/mobileApi.ts",import.meta.url),"utf8");
 const migration=readFileSync(new URL("../supabase/migrations/20261212000200_mobile_technician_messaging_access.sql",import.meta.url),"utf8");
 assert.match(auth,/context\.techniciansByBusinessId\.has\(businessId\)/);
 assert.match(migration,/is_active_business_technician/);
 assert.match(migration,/customer_messages/);
 assert.match(migration,/customer_message_attachments/);
 assert.match(migration,/or public\.is_active_business_technician/);
 assert.match(migration,/mobile_list_customer_conversations/);
});
test("assigned technicians can open the customer conversation from job details",()=>{
 const screen=readFileSync(new URL("../apps/mobile/app/(protected)/jobs/[businessId]/[jobId].tsx",import.meta.url),"utf8");
 assert.match(screen,/data\.assignment\.role/);
 assert.match(screen,/Message customer/);
 assert.match(screen,/conversationKey:`customer:\$\{job\.customer!\.id\}`/);
});
test("mobile send authorization runs before the shared sender",()=>{
 const route=readFileSync(new URL("../app/api/v1/mobile/businesses/[businessId]/conversations/[conversationKey]/messages/route.ts",import.meta.url),"utf8");
 assert.match(route,/canReplyToMobileConversation/);
 assert.match(route,/job_assignments/);
 assert.ok(route.indexOf("if(!allowed)")<route.indexOf("await replyToConversation"));
});
