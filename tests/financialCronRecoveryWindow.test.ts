import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

test("financial cron never initiates scheduled booking balance charges",async()=>{
 const source=await readFile(new URL("../app/api/cron/financial/route.ts",import.meta.url),"utf8");
 assert.match(source,/Collection belongs exclusively to the explicit job-completion flow/);
 assert.doesNotMatch(source,/processCompletedJobBilling/);
 assert.doesNotMatch(source,/balance_charge_scheduled_for/);
});
