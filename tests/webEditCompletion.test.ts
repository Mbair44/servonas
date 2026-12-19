import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {validateEditCompletion} from "../lib/jobs/editCompletion";

const equipment={fingerprint:"manifest-v1",manifest:[{key:"chair",name:"Chair",quantity:24}],returned:false};
function client(enforced:boolean,returned=false){
  const calls:string[]=[];
  return {calls,rpc:async(name:string)=>{
    calls.push(name);
    return {data:name==="job_workflow_enforced"?enforced:{...equipment,returned},error:null};
  }};
}
function confirmation(fingerprint=equipment.fingerprint){
  const form=new FormData();
  form.set("requestId","request-1");form.set("returnFingerprint",fingerprint);
  return form;
}
for(const role of ["owner","admin"]){
  test(`${role} can complete a dispatched job when the server resolves enforcement off`,async()=>{
    const db=client(false);
    assert.equal(await validateEditCompletion(db,"tenant","job","dispatched",confirmation()),null);
    assert.deepEqual(db.calls,["job_workflow_enforced","rental_return_context"]);
  });
}
test("enforced users must progress through operational steps",async()=>{
  const db=client(true);
  assert.match((await validateEditCompletion(db,"tenant","job","dispatched",confirmation()))!,/operational steps/);
  assert.deepEqual(db.calls,["job_workflow_enforced"]);
  assert.equal(await validateEditCompletion(client(true),"tenant","job","in_progress",confirmation()),null);
});
test("missing, stale and exception confirmations cannot save a completion",async()=>{
  assert.match((await validateEditCompletion(client(false),"tenant","job","dispatched",new FormData()))!,/physical equipment return/);
  assert.match((await validateEditCompletion(client(false),"tenant","job","dispatched",confirmation("old")))!,/physical equipment return/);
  const report=confirmation();report.set("returnOutcome","exception");
  assert.match((await validateEditCompletion(client(false),"tenant","job","dispatched",report))!,/physical equipment return/);
  assert.equal(await validateEditCompletion(client(false,true),"tenant","job","dispatched",new FormData()),null);
});
test("edit confirmation uses the canonical action and cancel stays client-side",async()=>{
  const read=(path:string)=>readFile(new URL(`../${path}`,import.meta.url),"utf8");
  const [form,dialog,actions,route]=await Promise.all([
    read("components/JobForm.tsx"),read("components/CompleteJobButton.tsx"),
    read("app/app/[businessSlug]/jobs/actions.ts"),
    read("app/api/v1/mobile/businesses/[businessId]/jobs/[jobId]/status/route.ts"),
  ]);
  assert.match(form,/confirmation\.forEach/);assert.match(form,/onClose=\{cancelCompletion\}/);
  assert.match(dialog,/Report Missing or Damaged Items/);
  assert.match(actions,/await changeJobStatus\(slug,jobId,formData\)/);
  assert.match(route,/Verify the physical equipment return using the rental completion action/);
});
