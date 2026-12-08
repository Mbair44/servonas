import {createHash} from "node:crypto";

export const AMENDMENT_PREVIEW_TTL_MS=15*60_000;
export const AMENDMENT_ACCEPTANCE_TTL_MS=30*60_000;
export const AMENDMENT_HOLD_TTL_MS=30*60_000;
export type AmendmentPricingMode="keep_original"|"new_date"|"custom";
export type AmendmentState="draft"|"previewed"|"awaiting_acceptance"|"ready_to_commit"|"committing"|"committed"|"recovery_required"|"rejected"|"expired"|"cancelled";
export type AmendmentActor={userId:string;role:"owner"|"admin"|"manager"|"staff"|"customer"|"service"};
export type AmendmentProposal={
 businessId:string;bookingId:string;amendmentId:string;amendmentRevision:number;baseBookingRevision:string;
 actor:AmendmentActor;pricingMode:AmendmentPricingMode;operationalChanges:Record<string,unknown>;
 proposalPayload:Record<string,unknown>;createdAt:string;previewExpiresAt:string;acceptanceExpiresAt:string;
 idempotencyKey:string;fingerprintVersion:"proposal-v1";
};
export type AcceptanceRecord={amendmentId:string;amendmentRevision:number;agreementFingerprint:string;method:"customer"|"staff_recorded";actor:AmendmentActor;customerId?:string|null;acceptedAt:string;expiresAt:string;};

const forbiddenFinancialKeys=new Set(["totalCents","subtotalCents","taxCents","taxTotalCents","amountPaidCents","balanceDueCents","overpaymentCents","paymentIntentId","stripePaymentIntentId","invoiceAdjustmentId"]);
const operationalKeys=new Set(["startsAt","endsAt","rentalDate","rentalEndDate"]);
const proposalKeys=new Set(["itemIds","packageIds","deliveryAddress","setupSelectionIds","teardownSelectionIds","discountCode"]);
const addressKeys=new Set(["streetAddress","city","state","postalCode"]);
const idArrayKeys=new Set(["itemIds","packageIds","setupSelectionIds","teardownSelectionIds"]);
function isIsoDate(value:unknown){return typeof value==="string"&&/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(value)&&!Number.isNaN(new Date(value).getTime());}
function rejectFinancialPayload(value:unknown,path:string,allowed:Set<string>):void{
 if(!value||typeof value!=="object"||Array.isArray(value))throw new Error(`Proposal field ${path} must be an object.`);
 for(const [key,child] of Object.entries(value as Record<string,unknown>)){
  if(forbiddenFinancialKeys.has(key)||!allowed.has(key))throw new Error(`Unsupported proposal field ${path}.${key}.`);
  if(["startsAt","endsAt","rentalDate","rentalEndDate"].includes(key)&&!isIsoDate(child))throw new Error(`Proposal field ${path}.${key} must be a valid ISO date.`);
  if(key==="deliveryAddress"){
   if(!child||typeof child!=="object"||Array.isArray(child))throw new Error("Proposal deliveryAddress must be an object.");
   for(const [addressKey,addressValue] of Object.entries(child as Record<string,unknown>)){
    if(!addressKeys.has(addressKey)||typeof addressValue!=="string"||addressValue.length>200)throw new Error(`Unsupported proposal field ${path}.deliveryAddress.${addressKey}.`);
   }
  }else if(idArrayKeys.has(key)){
   if(!Array.isArray(child)||child.length>100||child.some(item=>typeof item!=="string"||item.length===0||item.length>200))throw new Error(`Proposal field ${path}.${key} must be a bounded string array.`);
  }else if(key==="discountCode"&&(typeof child!=="string"||child.length>100))throw new Error(`Proposal field ${path}.discountCode is invalid.`);
 }
}
function normalize(value:unknown):unknown{
 if(value instanceof Date)return value.toISOString();
 if(Array.isArray(value))return value.map(normalize);
 if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value as Record<string,unknown>).sort(([a],[b])=>a.localeCompare(b)).map(([key,child])=>[key,normalize(child)]));
 return value;
}
export function canonicalProposalInput(input:Omit<AmendmentProposal,"fingerprintVersion">){
 if(!["keep_original","new_date","custom"].includes(input.pricingMode))throw new Error("Unsupported amendment pricing mode.");
 if(!input.businessId||!input.bookingId||!input.amendmentId||!input.baseBookingRevision||!input.idempotencyKey)throw new Error("Proposal identity is incomplete.");
 if(!Number.isSafeInteger(input.amendmentRevision)||input.amendmentRevision<1)throw new Error("Amendment revision is invalid.");
 rejectFinancialPayload(input.operationalChanges,"operationalChanges",operationalKeys);
 rejectFinancialPayload(input.proposalPayload,"proposalPayload",proposalKeys);
 if(!["owner","admin","manager","staff","customer","service"].includes(input.actor.role))throw new Error("Proposal actor role is invalid.");
 return normalize({...input,fingerprintVersion:"proposal-v1" as const});
}
export function proposalFingerprint(input:Omit<AmendmentProposal,"fingerprintVersion">){
 return createHash("sha256").update(JSON.stringify(canonicalProposalInput(input))).digest("hex");
}
export function assertIdempotencyReuse(input:{existingProposalFingerprint:string;incomingProposalFingerprint:string}){if(input.existingProposalFingerprint!==input.incomingProposalFingerprint)throw new Error("Idempotency key was already used for a different amendment proposal.");}
export function proposalExpiry(now:Date=new Date()){return {previewExpiresAt:new Date(now.getTime()+AMENDMENT_PREVIEW_TTL_MS),acceptanceExpiresAt:new Date(now.getTime()+AMENDMENT_ACCEPTANCE_TTL_MS),holdExpiresAt:new Date(now.getTime()+AMENDMENT_HOLD_TTL_MS)};}
export function canTransition(from:AmendmentState,to:AmendmentState){
 if(from===to)return true;
 const allowed:Record<AmendmentState,AmendmentState[]>={draft:["previewed","cancelled","expired","rejected"],previewed:["awaiting_acceptance","ready_to_commit","cancelled","expired","rejected"],awaiting_acceptance:["ready_to_commit","cancelled","expired","rejected"],ready_to_commit:["committing","cancelled","expired","rejected"],committing:["committed","recovery_required","rejected"],recovery_required:["committed","rejected"],committed:[],rejected:[],expired:[],cancelled:[]};
 return allowed[from].includes(to);
}
export function assertTransition(from:AmendmentState,to:AmendmentState){if(!canTransition(from,to))throw new Error(`Invalid amendment transition: ${from} -> ${to}.`);}
export function assertProposalNotExpired(proposal:{previewExpiresAt:string},now:Date=new Date()){if(new Date(proposal.previewExpiresAt).getTime()<=now.getTime())throw new Error("Amendment preview has expired and must be revalidated.");}
export function assertAcceptanceMatches(input:{proposal:{amendmentId:string;amendmentRevision:number;previewExpiresAt:string};acceptance:AcceptanceRecord;fingerprint:string},now:Date=new Date()){
 assertProposalNotExpired(input.proposal,now);
 if(input.acceptance.amendmentId!==input.proposal.amendmentId||input.acceptance.amendmentRevision!==input.proposal.amendmentRevision)throw new Error("Acceptance does not match the amendment revision.");
 if(input.acceptance.agreementFingerprint!==input.fingerprint)throw new Error("Acceptance does not match the amendment fingerprint.");
 if(new Date(input.acceptance.expiresAt).getTime()<=now.getTime())throw new Error("Amendment acceptance has expired.");
}
export function assertRecoveryTransition(from:AmendmentState,to:AmendmentState){if(from!=="recovery_required"||!(["committed","rejected"] as AmendmentState[]).includes(to))throw new Error("Recovery-required amendments may only be resolved by an authorized recovery action.");}
export function assertProposalActor(actor:AmendmentActor,mode:AmendmentPricingMode){if((mode==="new_date"||mode==="custom")&&!(["owner","admin"] as AmendmentActor["role"][]).includes(actor.role))throw new Error("Only owners and admins may create financial amendment proposals.");}
