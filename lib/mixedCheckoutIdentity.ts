import {createHmac,timingSafeEqual} from "node:crypto";
import type {SupabaseClient} from "@supabase/supabase-js";
import {finalizeMixedInvoiceLater} from "./mixedCheckoutFinalization";

type CheckoutContext={businessId:string;verifiedCheckoutSessionId:string;expiresAt:number};
type Acceptance={window:Record<string,unknown>;quote:Record<string,unknown>;account:string|null};
type RecordValue=Record<string,unknown>;
export type MixedCheckoutIdentityDiagnostics=Record<string,string>;
const record=(value:unknown)=>value&&typeof value==="object"&&!Array.isArray(value)?value as RecordValue:{};

function canonical(value:unknown):unknown {
 if(Array.isArray(value))return value.map(canonical);
 if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value)
  .sort(([left],[right])=>left<right?-1:left>right?1:0).map(([key,part])=>[key,canonical(part)]));
 return value;
}

function ordered(value:unknown,key:string){
 if(!Array.isArray(value))return value;
 return [...value].sort((left,right)=>String(record(left)[key]).localeCompare(String(record(right)[key]),"en-US"));
}

function normalizeIdentityWindow(window:Record<string,unknown>){
 const normalized={...window};
 // Google may return a postal code with or without the optional ZIP+4 suffix
 // for the same Place ID. Bind the canonical five-digit postal code while
 // retaining the full authoritative destination for delivery and tax.
 for(const key of ["zipCode","postalCode"]){
  if(typeof normalized[key]==="string"){
   const value=normalized[key].trim();
   const match=value.match(/^(\d{5})(?:-\d{4})?$/);
   if(match)normalized[key]=match[1];
  }
 }
 return normalized;
}

function normalizedAcceptance(accepted:Acceptance){
 const snapshot=record(accepted.quote.snapshot);
 const lines=Array.isArray(accepted.quote.lines)?accepted.quote.lines.map(line=>{
  const value=record(line);
  return {kind:value.kind,id:value.id,inventoryItemId:value.inventoryItemId,quantity:value.quantity,unitPriceCents:value.unitPriceCents,revision:value.revision,
   ...(Array.isArray(value.components)?{components:(ordered(value.components,"inventoryItemId") as unknown[]).map((component:unknown)=>{
    const part=record(component);
    return {inventoryItemId:part.inventoryItemId,quantity:part.quantity,listUnitPriceCents:part.listUnitPriceCents};
   })}:{}),
  };
 }).sort((left,right)=>`${left.kind}:${left.id}`.localeCompare(`${right.kind}:${right.id}`,"en-US")):accepted.quote.lines;
 const equipment=Array.isArray(accepted.quote.equipment)?(ordered(accepted.quote.equipment,"inventoryItemId") as unknown[]).map((item:unknown)=>{
  const value=record(item);return {inventoryItemId:value.inventoryItemId,quantity:value.quantity};
 }):accepted.quote.equipment;
 // The quote is regenerated on submit. Hash only stable checkout contract
 // fields; provider/geocoder metadata may legitimately differ between
 // equivalent requests. Financial values, schedule, inventory, revisions,
 // discount/setup snapshots, tax inputs, and payment allocation remain bound.
 const delivery=record(accepted.quote.delivery);
 const stableDelivery=Object.keys(delivery).length?{
  eligible:delivery.eligible,feeCents:delivery.feeCents,taxCents:delivery.taxCents,
  requiresQuote:delivery.requiresQuote,
 }:accepted.quote.delivery;
 const stableSnapshot={
  settings:record(snapshot.settings),customerExempt:snapshot.customerExempt,seasonalOffer:snapshot.seasonalOffer??null,
  setupService:snapshot.setupService===null?null:record(snapshot.setupService),lines:Array.isArray(snapshot.lines)?(ordered(snapshot.lines,"id") as unknown[]).map((line:unknown)=>{
   const value=record(line);
   return {id:value.id,amountCents:value.amountCents,taxable:value.taxable,taxCode:value.taxCode,taxCents:value.taxCents,discountCents:value.discountCents,discountEligible:value.discountEligible};
  }):snapshot.lines,
 };
 const quote={
  businessId:accepted.quote.businessId,electrical:accepted.quote.electrical,currency:accepted.quote.currency,paymentMode:accepted.quote.paymentMode,
  schedule:accepted.quote.schedule,seasonalOffer:accepted.quote.seasonalOffer,lines,equipment,
  delivery:stableDelivery,deliveryPolicy:accepted.quote.deliveryPolicy??null,discount:accepted.quote.discount,setupService:accepted.quote.setupService,
  subtotalCents:accepted.quote.subtotalCents,rentalSubtotalCents:accepted.quote.rentalSubtotalCents,
  addonSubtotalCents:accepted.quote.addonSubtotalCents,discountCents:accepted.quote.discountCents,
  deliveryFeeCents:accepted.quote.deliveryFeeCents,taxCents:accepted.quote.taxCents,
  totalCents:accepted.quote.totalCents,depositCents:accepted.quote.depositCents,
  remainingBalanceCents:accepted.quote.remainingBalanceCents,displayMode:accepted.quote.displayMode,
  paymentAllocation:accepted.quote.paymentAllocation,snapshot:stableSnapshot,
 };
 return {...accepted,quote};
}

function identityDigest(secret:string,context:CheckoutContext,accepted:Acceptance){
 const normalized=normalizedAcceptance(accepted);
 const {snapshot,...quote}=normalized.quote;
 const {settings,customerExempt,lines,setupService}=record(snapshot);
 const financialLines=Array.isArray(lines)?lines.map(line=>Object.fromEntries(
  Object.entries(record(line)).filter(([key])=>key!=="providerDetails"),
 )):lines;
 return createHmac("sha256",secret).update(JSON.stringify(canonical({
  scope:"mixed-checkout-v1",tenant:context.businessId,session:context.verifiedCheckoutSessionId,
  window:normalizeIdentityWindow(accepted.window),quote,account:accepted.account,tax:{settings,customerExempt,lines:financialLines,setupService},
 })));
}

const identityFields=(context:CheckoutContext,accepted:Acceptance):Record<string,unknown>=>{
 const normalized=normalizedAcceptance(accepted);
 return {tenant:context.businessId,session:context.verifiedCheckoutSessionId,account:normalized.account,
  ...Object.fromEntries(Object.entries(normalized.window).map(([key,value])=>[`window.${key}`,value])),quote:normalized.quote};
};
const identityDiagnosticFields=(context:CheckoutContext,accepted:Acceptance)=>({
 ...identityFields(context,accepted),
 tax:(()=>{const snapshot=record(normalizedAcceptance(accepted).quote.snapshot);return {settings:snapshot.settings,customerExempt:snapshot.customerExempt,
  lines:Array.isArray(snapshot.lines)?snapshot.lines.map(line=>Object.fromEntries(Object.entries(record(line)).filter(([key])=>key!=="providerDetails"))):snapshot.lines,
  setupService:snapshot.setupService};})(),
});
const identityDiagnosticFieldNames=["tenant","session","account","quote","tax","window.selections","window.firstName","window.lastName","window.email","window.phone","window.address","window.city","window.zipCode","window.rentalDate","window.rentalEndDate","window.startTime","window.endTime"];

export function identityFieldFingerprints(secret:string,context:CheckoutContext,accepted:Acceptance):MixedCheckoutIdentityDiagnostics{
 return Object.fromEntries(Object.entries(identityDiagnosticFields(context,accepted)).map(([field,value])=>[
  field,createHmac("sha256",secret).update(JSON.stringify(canonical(value))).digest("hex").slice(0,16),
 ]));
}

export function identityFieldMismatches(expected:MixedCheckoutIdentityDiagnostics,current:MixedCheckoutIdentityDiagnostics){
 return identityDiagnosticFieldNames.filter(field=>expected[field]!==current[field]).sort();
}

function checkContext(secret:string,context:CheckoutContext,now:number){
 if(Buffer.byteLength(secret)<32||!context.verifiedCheckoutSessionId||!context.businessId||
  !Number.isSafeInteger(context.expiresAt)||now>=context.expiresAt)throw Error("Checkout identity is no longer available.");
}

/** Call only after authenticating the server-owned checkout session and
 * regenerating the accepted authoritative quote. Never accept the context
 * or quote directly from a request body. */
export function issueMixedCheckoutIdentity(secret:string,context:CheckoutContext,accepted:Acceptance,now=Date.now()){
 checkContext(secret,context,now);
 const digest=identityDigest(secret,context,accepted).digest();
 const signature=createHmac("sha256",secret).update("mixed-checkout-token-v1:").update(digest)
  .update(String(context.expiresAt)).digest("base64url");
 return `v1.${signature}`;
}

export function verifyMixedCheckoutIdentity(secret:string,context:CheckoutContext,accepted:Acceptance,token:string,now=Date.now()){
 const expected=issueMixedCheckoutIdentity(secret,context,accepted,now);
 if(!/^v1\.[A-Za-z0-9_-]{43}$/.test(token)||!timingSafeEqual(Buffer.from(token),Buffer.from(expected))){
  throw Error("This checkout identity does not match your accepted quote.");
 }
 const id=identityDigest(secret,context,accepted).digest().subarray(0,16);
 id[6]=(id[6]&0x0f)|0x80;
 id[8]=(id[8]&0x3f)|0x80;
 const hex=id.toString("hex");
 return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}

export async function acceptServerMixedCheckout(db:SupabaseClient,secret:string,context:CheckoutContext,accepted:Acceptance,token:string,attemptId?:string){
 const requestId=verifyMixedCheckoutIdentity(secret,context,accepted,token);
 const normalized=normalizedAcceptance(accepted);
 const result=await db.rpc("accept_mixed_checkout_quote",{p_business:context.businessId,p_request:requestId,
  p_window:normalized.window,p_quote:normalized.quote,p_account:normalized.account});
 if(result.error||!result.data){
  const error=result.error as ({code?:unknown;message?:unknown;details?:unknown;hint?:unknown}|null);
  console.error("Mixed checkout reservation RPC failed",{
   attemptId:attemptId??null,
   businessId:context.businessId,
   operation:"accept_mixed_checkout_quote",
   errorCode:typeof error?.code==="string"?error.code:null,
   errorMessage:typeof error?.message==="string"?error.message:null,
   constraint:typeof error?.details==="string"?error.details:null,
   hint:typeof error?.hint==="string"?error.hint:null,
  });
  throw Error("The accepted checkout could not be reserved.");
 }
 const state=result.data;
 if(["ready","invoice_later","submitted","session_attached","paid_review","terminal_review"].includes(state.status)){
  const origin=await db.rpc("register_booking_confirmation_origin",{p_business:context.businessId,p_booking:state.booking_id,p_source:"customer",p_actor:null});
  if(origin.error)throw Error("The booking origin could not be recorded.");
 }
 const status=state.status==="invoice_later"?await finalizeMixedInvoiceLater(db,{
  businessId:context.businessId,bookingId:state.booking_id,
 },state.quote_fingerprint):state.status;
 return {bookingId:state.booking_id,status};
}
