import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
const read=(p:string)=>readFile(new URL(`../${p}`,import.meta.url),"utf8");
test("quarantined payment operations require platform evidence and an immutable audit",async()=>{const [sql,service]=await Promise.all([read("supabase/migrations/20261118000400_completed_job_payment_reconciliation.sql"),read("lib/financial/completedJobPaymentReconciliation.ts")]);assert.match(sql,/is_servonas_platform_admin\(\)/);assert.match(sql,/completed_job_payment_operation_audits/);assert.match(sql,/v\.status<>'quarantined'/);assert.match(sql,/Verified provider evidence is required/);assert.match(service,/isServonasPlatformAdmin/);assert.match(service,/providerPaymentIntentId/);});
