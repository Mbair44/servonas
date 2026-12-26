import Stripe from "stripe";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {execFileSync} from "node:child_process";
import {reconcileAutomaticFailure} from "../lib/financial/reconcileAutomaticFailure";

const key=process.env.JIRA183_STRIPE_TEST_SECRET_KEY??"";
const account=process.env.JIRA183_STRIPE_TEST_ACCOUNT_ID??"";
const psql=process.env.JIRA183_PSQL, socket=process.env.JIRA183_PG_SOCKET;
if(!key.startsWith("sk_test_")||!/^acct_[a-zA-Z0-9]+$/.test(account)||!psql||!socket?.startsWith("/private/tmp/jira183-stripe-pg-"))
 throw new Error("Dedicated test-mode credentials and disposable database required");
const stripe=new Stripe(key);
const business="00000000-0000-0000-0000-000000000001",booking="00000000-0000-0000-0000-000000000003";
const job="00000000-0000-0000-0000-000000000002",payment=randomUUID();
const literal=(v:unknown)=>v==null?"null":"'"+String(v).replaceAll("'","''")+"'";
function sql(statement:string){
 return execFileSync(psql!,["-X","-qAt","-h",socket!,"-d","postgres","-v","ON_ERROR_STOP=1","-c",
  "select set_config('request.jwt.claim.role','service_role',false); "+statement],{encoding:"utf8"}).trim().split("\n").at(-1)!;
}
const db={async rpc(name:string,args:Record<string,unknown>){
 if(!["record_automatic_decline_evidence","reconcile_retired_automatic_payment"].includes(name))throw new Error("Unexpected RPC");
 const fields=Object.entries(args).map(([k,v])=>{if(!/^p_[a-z_]+$/.test(k))throw new Error("Invalid argument");return k+" => "+literal(typeof v==="object"&&v!==null?JSON.stringify(v):v);});
 return {data:sql("select public."+name+"("+fields.join(",")+")")==="t",error:null};
}};
async function main(){
 const original="00000000-0000-0000-0000-000000000004";
 sql("update payments set id="+literal(payment)+" where id="+literal(original));
 sql("update payment_attempts set payment_id="+literal(payment)+" where payment_id="+literal(original));
 sql("update completed_job_payment_operations set payment_id="+literal(payment)+" where payment_id="+literal(original));
 const opts={stripeAccount:account};
 const balance=await stripe.balance.retrieve({},opts);
 assert.equal(balance.livemode,false,"Refusing non-test connected account");
 let intent:Stripe.PaymentIntent|undefined;
 try{
  await stripe.paymentIntents.create({amount:9250,currency:"usd",payment_method_types:["card"],
   payment_method:"pm_card_visa_chargeDeclinedInsufficientFunds",confirm:true,off_session:true,
   metadata:{business_id:business,payment_id:payment,servonas_kind:"rental_completion_autopay"}},opts);
  throw new Error("Expected test decline");
 }catch(error){
  if(!(error instanceof Stripe.errors.StripeCardError))throw error;
  const raw=error.payment_intent as Stripe.PaymentIntent|undefined;
  assert.ok(raw?.id);assert.equal(raw.livemode,false);intent=raw;
 }
 assert.ok(intent);
 assert.equal(await reconcileAutomaticFailure(db,{stripe,accountId:account,businessId:business,
  paymentId:payment,intentId:intent.id,amountCents:9250,currency:"USD",occurredAt:null}),true);
 const failed=sql("select status from payments where id="+literal(payment));
 assert.equal(failed,"failed");
 const recovered=await stripe.paymentIntents.create({amount:9250,currency:"usd",payment_method_types:["card"],
  payment_method:"pm_card_visa",confirm:true,metadata:{business_id:business,booking_id:booking}},opts);
 assert.equal(recovered.livemode,false);assert.equal(recovered.status,"succeeded");
 const record="select record_rental_stripe_payment("+[business,booking,null,job,null,account,recovered.id,null,
  typeof recovered.latest_charge==="string"?recovered.latest_charge:null,9250,0,0,9250,"USD","card",
  new Date().toISOString(),"balance","jira183-test:"+recovered.id].map(literal).join(",")+")";
 sql(record);sql(record);
 assert.equal(sql("select amount_paid_cents||'|'||balance_due_cents from bookings where id="+literal(booking)),"18500|0");
 assert.equal(sql("select payment_status||'|'||status from jobs where id="+literal(job)),"paid|completed");
 assert.equal(sql("select count(*) from payments where provider_payment_intent_id="+literal(recovered.id)),"1");
 console.log("PASS: Stripe test-mode decline, retirement, local reconciliation and payment replay");
}
main().catch(()=>{console.error("Stripe test-mode lifecycle failed; inspect the isolated test account and local fixture.");process.exitCode=1;});
