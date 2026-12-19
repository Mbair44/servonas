import test from "node:test";
import assert from "node:assert/strict";
import {prepareAssistantCompletion,confirmAssistantCompletion} from "../lib/jobs/assistantCompletion";

function actor(enforced=false){
 const calls:string[]=[];
 const supabase={
  from:()=>({select:()=>({eq:()=>({eq:()=>({eq:()=>({maybeSingle:async()=>({
   data:{id:"job",status:"dispatched",title:"Pickup",customer_id:"customer"},error:null
  })})})})})}),
  rpc:async(name:string)=>{
   calls.push(name);
   if(name==="job_workflow_enforced")return {data:enforced,error:null};
   if(name==="rental_return_context")return {data:{fingerprint:"current",returned:false,hasException:false,
    manifest:[{key:"inventory:1",name:"Chair",quantity:2}]},error:null};
   throw new Error("Unexpected mutation");
  }
 };
 return {actor:{supabase,business:{id:"tenant"},user:{id:"user"},role:"admin"},calls};
}
test("assistant asks for physical return confirmation before mutation",async()=>{
 const a=actor();
 const result=await prepareAssistantCompletion(a.actor,"job");
 assert.equal(result.pendingAction?.actionType,"completeRentalJob");
 assert.match(result.pendingAction?.summary??"",/physically returned/);
 assert.deepEqual(a.calls,["job_workflow_enforced","rental_return_context"]);
});
test("assistant cannot skip enforced steps or confirm a changed manifest",async()=>{
 await assert.rejects(prepareAssistantCompletion(actor(true).actor,"job"),/required operational steps/);
 const a=actor();
 await assert.rejects(confirmAssistantCompletion(a.actor,"job","stale","request"),/equipment changed/);
 assert.ok(!a.calls.includes("record_rental_return"));
});
