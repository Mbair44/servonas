import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

const read=(path:string)=>readFileSync(new URL(`../${path}`,import.meta.url),"utf8");

test("delivery lead collection uses live operation assignment and the existing transactional RPC",()=>{
  const actions=read("app/tech/rental-actions.ts");
  const payment=read("app/tech/actions.ts");
  assert.match(actions,/authorizedOperation\(operationId\)/);
  assert.match(actions,/operation\.operation_type!=="delivery"/);
  assert.match(actions,/assignment_role","primary"/);
  assert.match(actions,/can_collect_assigned_job_payment/);
  assert.match(actions,/recordTechnicianPayment\(operation\.job_id,form,path\)/);
  assert.match(payment,/technician_record_job_payment/);
  assert.match(payment,/revalidatePath\(returnPath\)/);
});

test("rental operation renders v2 status and the existing payment form in place",()=>{
  const page=read("app/tech/rental-operations/[operationId]/page.tsx");
  assert.match(page,/technician_operational_payment_summary_(?:v2|for_operation_v1)/);
  assert.match(page,/collectionAuthorized/);
  assert.match(page,/TechnicianPaymentForm action=\{recordRentalOperationPayment/);
  assert.match(page,/\{collectionControl\}/);
  assert.match(page,/transitionRentalOperation/);
});
