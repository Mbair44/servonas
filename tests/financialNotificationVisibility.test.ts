import assert from "node:assert/strict";
import test from "node:test";
import {financialNotificationFilter} from "../lib/financial/notificationVisibility.ts";

test("financial and tax notices follow current permission, including historical notices",()=>{
 const rows=[
  {category:"payments",type:"paid_booking_job_creation_failed"},
  {category:"system",type:"checkout_tax_failure"},
  {category:"system",type:"checkout_tax_exemption_review"},
  {category:"system",type:"operational_schedule_changed"},
 ];
 assert.deepEqual(financialNotificationFilter(rows,false),[rows[3]]);
 assert.deepEqual(financialNotificationFilter(rows,true),rows);
});
