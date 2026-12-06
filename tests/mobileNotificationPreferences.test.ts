import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";

const read=(path:string)=>readFile(path,"utf8");

test("notification preferences preserve defaults and employee tenant isolation",async()=>{
 const migration=await read("supabase/migrations/20261205000200_mobile_notification_preferences.sql");
 const foundation=await read("supabase/migrations/20261119000400_mobile_push_notification_foundation.sql");
 const page=await read("app/app/[businessSlug]/team/[employeeId]/page.tsx");
 const actions=await read("app/app/[businessSlug]/team/workforceActions.ts");
 for(const column of ["receive_incoming_text_notifications","receive_new_booking_notifications","receive_successful_payment_notifications","receive_missed_call_notifications","receive_job_assignment_notifications","receive_booking_change_notifications"]){assert.match(`${foundation}\n${migration}`,new RegExp(`${column} boolean not null default (true|false)`));assert.match(page,new RegExp(column));}
 assert.match(actions,/requireWorkspaceCapability\(slug,"team_management"\)/);
 assert.match(actions,/p_business_id:business\.id/);
 assert.match(actions,/p_employee_id:employeeId/);
 assert.match(page,/eq\("business_id",business\.id\)\.eq\("employee_id",employeeId\)/);
});

test("only the existing incoming-message event is dispatched",async()=>{
 const dispatcher=await read("lib/mobilePush/notificationPreferences.ts");
 const dispatcherWorker=await read("lib/mobilePush/dispatcher.ts");
 const twilio=await read("app/api/twilio/inbound/route.ts");
 assert.match(dispatcher,/MobileNotificationEvent="incoming_customer_message"/);
 assert.match(dispatcher,/return key\?preference\?\.\[key\]===true:false/);
 assert.match(dispatcherWorker,/shouldDispatchMobileNotification\("incoming_customer_message",pref\)/);
 assert.match(dispatcherWorker,/MOBILE_NOTIFICATION_PREFERENCES_ENABLED===\"true\"/);
 assert.match(dispatcherWorker,/notificationPreferencesEnabled&&employee/);
 assert.match(twilio,/enqueue_inbound_message_push_intents/);
 assert.doesNotMatch(dispatcher,/new_booking|successful_payment|missed_call|job_assignment|booking_change/);
});

test("existing push reliability and emergency controls remain intact",async()=>{
 const [dispatcherWorker,foundation,guard]=await Promise.all([
  read("lib/mobilePush/dispatcher.ts"),
  read("supabase/migrations/20261119000400_mobile_push_notification_foundation.sql"),
  read("supabase/migrations/20261204000100_mobile_push_installation_delivery_guard.sql"),
 ]);
 for(const token of ["claim_inbound_message_push_outbox","begin_inbound_message_push_submission","complete_inbound_message_push_submission","reconcile_recent_inbound_message_push_intents","maxRetries=5"]){assert.match(dispatcherWorker,new RegExp(token));}
 assert.match(foundation,/unique\(business_id,message_id,device_registration_id\)/);
 assert.match(guard,/installation_id/);
});
