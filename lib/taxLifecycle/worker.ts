import type Stripe from "stripe";
import type {SupabaseClient} from "@supabase/supabase-js";

type Line={reference:string;amountCents:number;taxCents:number};
type Evidence={calculationId:string;displayMode:"inclusive"|"exclusive";taxCents:number;lines:Line[];recognizedAt?:string};
export type TaxJob={id:string;business_id:string;booking_id:string;connected_account_id:string;kind:"booking"|"amendment"|"refund";reference:string;calculation_id:string|null;original_job_id:string|null;payload:Evidence & {fullReversal?:boolean};lease_token:string};
export class TaxReviewError extends Error { transactionId:string|null=null; }
const fail=(message:string):never=>{throw new TaxReviewError(message);};
export function validateTaxLines(lines:Line[]){
 if(!Array.isArray(lines)||!lines.length||new Set(lines.map(l=>l.reference)).size!==lines.length||
  lines.some(l=>typeof l.reference!=="string"||!l.reference||!Number.isSafeInteger(l.amountCents)||l.amountCents<0||!Number.isSafeInteger(l.taxCents)||l.taxCents<0))fail("Invalid tax line evidence");
}
export function matchTaxLines(expected:Line[],actual:Array<{id:string;reference:string;amount:number;amount_tax:number}>){
 validateTaxLines(expected);
 if(actual.length!==expected.length||new Set(actual.map(l=>l.reference)).size!==actual.length)fail("Incomplete Stripe transaction lines");
 const map=new Map(actual.map(l=>[l.reference,l]));
 for(const line of expected){const found=map.get(line.reference);if(!found||found.amount!==line.amountCents||found.amount_tax!==line.taxCents)fail("Stripe transaction line does not match accepted tax");}
 return map;
}
export async function postTaxJob(job:TaxJob,db:SupabaseClient,stripe:Stripe){
 if(process.env.STRIPE_TAX_LIFECYCLE_RECOGNITION!=="final_payment")throw new Error("Tax lifecycle is paused.");
 const account=job.connected_account_id;
 const {data:owner,error:ownerError}=await db.from("business_payment_accounts").select("provider_account_id").eq("business_id",job.business_id).eq("provider","stripe").maybeSingle();
 if(ownerError)throw new Error("Account lookup failed");
 if(!owner||owner.provider_account_id!==account)fail("Connected account ownership changed");
 const options={stripeAccount:account,idempotencyKey:job.reference};
 if(job.kind!=="booking"){
  if(!job.original_job_id)fail("Original transaction missing");
  const {data:parent,error}=await db.from("stripe_tax_lifecycle_jobs").select("business_id,booking_id,connected_account_id,status,stripe_transaction_id,payload").eq("id",job.original_job_id).eq("business_id",job.business_id).maybeSingle();
  if(error)throw new Error("Original transaction lookup failed");
  if(parent&&["pending","processing","retry"].includes(parent.status))throw new Error("Original transaction is pending");
  if(!parent||parent.status!=="posted"||parent.connected_account_id!==account||parent.booking_id!==job.booking_id||!parent.stripe_transaction_id)fail("Original transaction not available for this tenant");
 }
 if(job.kind!=="refund"){
  const e=job.payload;validateTaxLines(e.lines);
  if(!job.calculation_id||job.calculation_id!==e.calculationId||e.lines.reduce((s,l)=>s+l.taxCents,0)!==e.taxCents)fail("Accepted calculation evidence does not reconcile");
  const postedAt=e.recognizedAt?Math.floor(Date.parse(e.recognizedAt)/1000):undefined;
  if(postedAt!==undefined&&!Number.isSafeInteger(postedAt))fail("Invalid recognition timestamp");
  const gate=await db.rpc("authorize_forward_tax_job",{p_job_id:job.id,p_lease:job.lease_token});
  if(gate.error||gate.data!==true)throw new Error("Tax lifecycle authorization paused or unavailable.");
  const transaction=await stripe.tax.transactions.createFromCalculation({calculation:job.calculation_id!,reference:job.reference,...(postedAt?{posted_at:postedAt}:{}),metadata:{business_id:job.business_id,booking_id:job.booking_id}},options);
  try{
   if(transaction.reference!==job.reference||transaction.type!=="transaction"||transaction.currency!=="usd")fail("Stripe transaction identity mismatch");
   const lines=[];for await(const line of stripe.tax.transactions.listLineItems(transaction.id,{limit:100},{stripeAccount:account}))lines.push(line);
   matchTaxLines(e.lines,lines);
  }catch(error){if(error instanceof TaxReviewError)error.transactionId=transaction.id;throw error;}
  return transaction.id;
 }
 if(!job.original_job_id)fail("Original transaction missing");
 const {data:original,error}=await db.from("stripe_tax_lifecycle_jobs").select("business_id,booking_id,connected_account_id,status,stripe_transaction_id,payload").eq("id",job.original_job_id).eq("business_id",job.business_id).maybeSingle();
 if(error)throw new Error("Original transaction lookup failed");
 if(!original||original.status!=="posted"||original.connected_account_id!==account||original.booking_id!==job.booking_id||!original.stripe_transaction_id)fail("Original transaction not available for this tenant");
 const originalLines=[];for await(const line of stripe.tax.transactions.listLineItems(original!.stripe_transaction_id,{limit:100},{stripeAccount:account}))originalLines.push(line);
 const map=matchTaxLines((original!.payload as Evidence).lines,originalLines);
 validateTaxLines(job.payload.lines);
 const reversalLines=job.payload.lines.map(l=>{
  const source=map.get(l.reference);if(!source||l.amountCents>source.amount||l.taxCents>source.amount_tax)fail("Refund exceeds original tax line");
  return {original_line_item:source!.id,reference:l.reference+"-refund",amount:-l.amountCents,amount_tax:-l.taxCents};
 });
 const full=job.payload.fullReversal===true;
 if(full&&(job.payload.lines.length!==map.size||job.payload.lines.some(l=>{const src=map.get(l.reference);return !src||src.amount!==l.amountCents||src.amount_tax!==l.taxCents;})))fail("Full reversal does not match original");
 const gate=await db.rpc("authorize_forward_tax_job",{p_job_id:job.id,p_lease:job.lease_token});
 if(gate.error||gate.data!==true)throw new Error("Tax lifecycle authorization paused or unavailable.");
 const reversal=await stripe.tax.transactions.createReversal({mode:full?"full":"partial",original_transaction:original!.stripe_transaction_id,reference:job.reference,...(full?{}:{line_items:reversalLines}),metadata:{business_id:job.business_id,booking_id:job.booking_id}},options);
 if(reversal.reference!==job.reference||reversal.type!=="reversal"||reversal.reversal?.original_transaction!==original!.stripe_transaction_id)fail("Stripe reversal identity mismatch");
 try{
  const reversed:Stripe.Tax.TransactionLineItem[]=[];for await(const line of stripe.tax.transactions.listLineItems(reversal.id,{limit:100},{stripeAccount:account}))reversed.push(line);
  if(reversed.length!==job.payload.lines.length||job.payload.lines.some(l=>!reversed.some(r=>r.reversal?.original_line_item===map.get(l.reference)?.id&&r.amount===-l.amountCents&&r.amount_tax===-l.taxCents)))fail("Stripe reversal lines do not match allocation");
 }catch(error){if(error instanceof TaxReviewError)error.transactionId=reversal.id;throw error;}
 return reversal.id;
}

export async function drainTaxJobs(db:SupabaseClient,stripe:Stripe,limit=20){
 const counts={posted:0,retry:0,review:0};
 for(let i=0;i<limit;i++){
  const claim=await db.rpc("claim_forward_tax_job");if(claim.error)throw new Error("Tax job claim failed");
  const job=(claim.data as TaxJob[]|null)?.[0];if(!job)break;
  let status:"posted"|"retry"|"review"="posted",transaction:string|null=null,message:string|null=null;
  try{transaction=await postTaxJob(job,db,stripe);}
  catch(error){
   const e=error as {type?:string;statusCode?:number;message?:string};
   if(error instanceof TaxReviewError)transaction=error.transactionId;
   status=error instanceof TaxReviewError||(typeof e.statusCode==="number"&&e.statusCode>=400&&e.statusCode<500&&e.statusCode!==409&&e.statusCode!==429)?"review":"retry";
   message=error instanceof TaxReviewError?error.message:`Stripe or ledger error ${e.type??"unknown"}`;
  }
  const finish=await db.rpc("finish_forward_tax_job",{p_id:job.id,p_lease:job.lease_token,p_status:status,p_transaction:transaction,p_error:message});
  if(finish.error||!finish.data)throw new Error("Tax job lease completion failed");
  counts[status]++;
 }
 return counts;
}
