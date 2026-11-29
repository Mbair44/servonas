import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

const migration=readFileSync("supabase/migrations/20261129000300_pay_period_schedule_save_rpc.sql","utf8");
const action=readFileSync("app/app/[businessSlug]/time-clock/pay-periods/actions.ts","utf8");
const form=readFileSync("components/PayPeriodScheduleForm.tsx","utf8");

test("schedule saving is a locked owner/admin RPC and direct authenticated inserts are revoked",()=>{
 assert.match(migration,/save_pay_period_schedule_revision/);
 assert.match(migration,/security definer/);
 assert.match(migration,/set search_path=public/);
 assert.match(migration,/pg_advisory_xact_lock\(hashtextextended\('pay-period-generation:'/);
 assert.match(migration,/drop policy if exists "owners admins create pay period schedules"/);
 assert.match(migration,/revoke insert,update,delete on public\.pay_period_schedule_revisions from authenticated/);
 assert.match(migration,/has_business_role\(p_business_id,array\['owner','admin'\]\)/);
 assert.match(migration,/An exact retry is safe/);
 assert.match(migration,/avoid a gap or rewrite/);
 assert.match(migration,/grant execute on function public\.save_pay_period_schedule_revision/);
});

test("the form saves through the authenticated action and reports generation separately",()=>{
 assert.match(action,/requireWorkspace/);
 assert.match(action,/canManageBusiness/);
 assert.match(action,/save_pay_period_schedule_revision/);
 assert.match(action,/generatePayPeriods/);
 assert.match(action,/scheduleSaved=1/);
 assert.match(action,/retryPayPeriodGeneration/);
 assert.match(action,/let result:\{generated:boolean;futureStart:string\|null\}/);
 assert.match(action,/try\{result=await generateCurrentPeriods[\s\S]*?\}\n catch\(generationError\)[\s\S]*?\}\n revalidatePath[\s\S]*?redirect\(destination\(slug,"success"/);
 assert.match(form,/Save Pay Schedule/);
 assert.match(form,/action=\{action\}/);
 assert.doesNotMatch(form,/Saving is not enabled yet/);
});
