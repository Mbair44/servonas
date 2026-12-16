export type RefundTaxLine={reference:string;amountCents:number;taxCents:number};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function refundableCents(amount:number,refunded:number,reserved:number){
 if(![amount,refunded,reserved].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error("Invalid payment amounts.");
 return Math.max(0,amount-refunded-reserved);
}
export function parseRefundReviewForm(form:FormData){
 const value=(key:string)=>String(form.get(key)??"").trim();
 const paymentId=value("paymentId"),key=value("key"),taxJobId=value("taxJobId")||null,amendmentId=value("amendmentId")||null;
 if(![paymentId,key,...(taxJobId?[taxJobId]:[]),...(amendmentId?[amendmentId]:[])].every(s=>uuid.test(s)))throw Error("Invalid request identity.");
 const integer=(key:string)=>{const raw=value(key);const n=Number(raw);if(!/^\d+$/.test(raw)||!Number.isSafeInteger(n))throw Error("Enter whole cents.");return n;};
 const amountCents=integer("amountCents"),nonTaxCents=integer("nonTaxCents"),reason=value("reason");
 if(amountCents<=0||reason.length<3||reason.length>1000||value("confirm")!=="yes")throw Error("Amount, reason and confirmation are required.");
 let lines:RefundTaxLine[];
 try{lines=JSON.parse(value("lines")||"[]");}catch{throw Error("Tax allocation must be valid JSON.");}
 if(!Array.isArray(lines)||lines.some(l=>!l||typeof l.reference!=="string"||!l.reference||![l.amountCents,l.taxCents].every(n=>Number.isSafeInteger(n)&&n>=0))
  ||new Set(lines.map(l=>l.reference)).size!==lines.length)throw Error("Invalid tax allocation.");
 return {paymentId,key,taxJobId,amendmentId,amountCents,nonTaxCents,reason,lines,confirmed:true};
}

export function canReviewRefunds(role:string|null|undefined,isPlatformAdmin:boolean){
 return !isPlatformAdmin&&(role==="owner"||role==="admin");
}
