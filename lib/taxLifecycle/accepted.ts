/** Only call while creating a new booking. Never attach this evidence to an existing booking. */
export function markNewBookingTaxLifecycle<T extends {
 calculationId:string|null; providerMetadata:unknown; settings:{calculationMethod:string;displayMode:string};
 lines:Array<{id:string;amountCents:number;taxCents:number;providerDetails:unknown}>;
}>(snapshot:T, policy:string|undefined, startAt?:string):T & {taxLifecycle?:unknown} {
 if(policy!=="first_successful_payment"||snapshot.settings.calculationMethod!=="automatic"||!snapshot.calculationId)return snapshot;
 if(!startAt||!Number.isFinite(Date.parse(startAt)))throw new Error("Tax lifecycle start time is required.");
 const meta=snapshot.providerMetadata as {connectedAccountId?:unknown}|null;
 if(typeof meta?.connectedAccountId!=="string"||!meta.connectedAccountId.startsWith("acct_"))throw new Error("Tax account evidence is unavailable.");
 const lines=snapshot.lines.filter(line=>line.providerDetails!=null).map(({id,amountCents,taxCents})=>({reference:id,amountCents,taxCents}));
 if(!lines.length||new Set(lines.map(l=>l.reference)).size!==lines.length||lines.some(l=>!Number.isSafeInteger(l.amountCents)||l.amountCents<=0||!Number.isSafeInteger(l.taxCents)||l.taxCents<0))throw new Error("Tax line evidence is incomplete.");
 return {...snapshot,taxLifecycle:{version:1,recognition:policy,startAt:new Date(startAt).toISOString(),connectedAccountId:meta.connectedAccountId,calculationId:snapshot.calculationId,displayMode:snapshot.settings.displayMode,taxCents:lines.reduce((s,l)=>s+l.taxCents,0),lines}};
}
