import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {dispatchPaymentFailures} from "../lib/paymentFailure/worker";

const psql=process.env.JIRA183_PSQL,socket=process.env.JIRA183_PG_SOCKET;
if(!psql||!socket?.startsWith("/private/tmp/jira183-notify-pg-")||process.env.JIRA183_FAILURE_DELIVERY_MODE!=="live")
 throw Error("Disposable notification fixture required");
function sql(statement:string){
 return execFileSync(psql!,["-X","-qAt","-h",socket!,"-d","postgres","-v","ON_ERROR_STOP=1","-c",statement],
  {encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
}
const literal=(v:unknown)=>v==null?"null":"'"+String(v).replaceAll("'","''")+"'";
const db={async rpc(name:string,args:Record<string,unknown>){
 const allowed=["claim_payment_failure_deliveries","payment_failure_delivery_context","finish_payment_failure_delivery"];
 if(!allowed.includes(name)||Object.keys(args).some(k=>!/^p_[a-z_]+$/.test(k)))throw Error("Unexpected RPC");
 const call=name+"("+Object.entries(args).map(([k,v])=>k+" => "+literal(v)).join(",")+")";
 const value=name==="claim_payment_failure_deliveries"?
  sql("select coalesce(jsonb_agg(to_jsonb(t)),'[]') from "+call+" t"):
  sql("select coalesce(to_jsonb("+call+")::text,'null')");
 return {data:JSON.parse(value),error:null};
}};
let sms=0,push=0;
const providers={
 consent:async()=>({allowed:true,reason:"express"}),
 sms:async(c:{balanceCents:number})=>{assert.equal(c.balanceCents,9250);sms++;return {sid:"synthetic_sms"};},
 push:async()=>{push++;return {kind:"accepted" as const,ticketId:"synthetic_ticket"};}
};
async function main(){
assert.equal((await dispatchPaymentFailures(db,{...providers,consent:async()=>({allowed:false,reason:"marketing_consent_missing"})})).claimed,3);
assert.equal(sms,0);assert.equal(push,2);
assert.equal(sql("select count(*) from payment_failure_deliveries where channel='sms' and status='suppressed' and outcome='marketing_consent_missing'"),"1");
// Explicitly reset the disposable fixture to test a separate consent scenario.
sql("update payment_failure_deliveries set status='pending' where channel='sms'");
assert.equal((await dispatchPaymentFailures(db,providers)).claimed,1);
assert.equal((await dispatchPaymentFailures(db,providers)).claimed,0);
assert.equal(sms,1);assert.equal(push,2);
assert.equal(sql("select count(*) from payment_failure_deliveries where status='accepted'"),"3");
console.log("PASS: real local worker with stubbed push and SMS, replay suppressed");
}
main().catch(error=>{console.error(error);process.exitCode=1;});
