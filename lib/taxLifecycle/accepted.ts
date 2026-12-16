/** Only call while creating a new booking. Never attach this evidence to an existing booking. */
export function markNewBookingTaxLifecycle<T extends {
 calculationId:string|null; providerMetadata:unknown; settings:{calculationMethod:string;displayMode:string};
 lines:Array<{id:string;amountCents:number;taxCents:number;providerDetails:unknown}>;
}>(snapshot:T, policy:string|undefined, startAt?:string):T & {taxLifecycle?:unknown} {
 if(policy!=="final_payment"||snapshot.settings.calculationMethod!=="automatic"||!snapshot.calculationId)return snapshot;
 if(!startAt||!Number.isFinite(Date.parse(startAt)))throw new Error("Tax lifecycle start time is required.");
 const meta=snapshot.providerMetadata as {connectedAccountId?:unknown}|null;
 if(typeof meta?.connectedAccountId!=="string"||!meta.connectedAccountId.startsWith("acct_"))throw new Error("Tax account evidence is unavailable.");
 const lines=snapshot.lines.filter(line=>line.providerDetails!=null).map(({id,amountCents,taxCents})=>({reference:id,amountCents,taxCents}));
 if(!lines.length||new Set(lines.map(l=>l.reference)).size!==lines.length||lines.some(l=>!Number.isSafeInteger(l.amountCents)||l.amountCents<=0||!Number.isSafeInteger(l.taxCents)||l.taxCents<0))throw new Error("Tax line evidence is incomplete.");
 return {...snapshot,taxLifecycle:{version:1,recognition:policy,startAt:new Date(startAt).toISOString(),connectedAccountId:meta.connectedAccountId,calculationId:snapshot.calculationId,displayMode:snapshot.settings.displayMode,taxCents:lines.reduce((s,l)=>s+l.taxCents,0),lines}};
}

export type TenantTaxEligibility={businessId:string;activationId:string;startAt:string;connectedAccountId:string};
/** Database controls are authoritative. The environment flag remains an emergency stop. */
export async function loadTenantTaxEligibility(db:{rpc:(name:string,args:Record<string,string>)=>PromiseLike<{data:unknown;error:unknown}>},businessId:string,policy=process.env.STRIPE_TAX_LIFECYCLE_RECOGNITION):Promise<TenantTaxEligibility|null>{
 if(policy!=="final_payment")return null;
 const {data,error}=await db.rpc("forward_tax_tenant_eligibility",{p_business_id:businessId});
 if(error)throw new Error("Tax lifecycle eligibility could not be verified.");
 if(!data)return null;
 const e=data as TenantTaxEligibility;
 if(e.businessId!==businessId||!e.activationId||!Number.isFinite(Date.parse(e.startAt))||!/^acct_[A-Za-z0-9]+$/.test(e.connectedAccountId))throw new Error("Tax lifecycle eligibility is invalid.");
 return e;
}
export function bindTenantTaxLifecycle<T extends {calculationId:string|null;providerMetadata:unknown;settings:{calculationMethod:string;displayMode:string};lines:Array<{id:string;amountCents:number;taxCents:number;providerDetails:unknown}>}>(snapshot:T,scope:TenantTaxEligibility|null){
 if(!scope)return snapshot as T & {taxLifecycle?:unknown};
 const marked=markNewBookingTaxLifecycle(snapshot,"final_payment",scope.startAt);
 if(!marked.taxLifecycle)return marked;
 const evidence=marked.taxLifecycle as {connectedAccountId:string};
 if(evidence.connectedAccountId!==scope.connectedAccountId)throw new Error("Tax lifecycle connected account mismatch.");
 return {...marked,taxLifecycle:{...evidence,businessId:scope.businessId,activationId:scope.activationId}};
}
