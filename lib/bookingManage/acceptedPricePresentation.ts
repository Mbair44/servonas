/** Present only reconciled accepted price evidence. Never infer a discount
 * allocation from the current catalog or a percentage alone. */
type Line = {id:string;name:string;quantity:number;package?:boolean};
type Amounts = {subtotal:number;discount:number;delivery:number;tax:number;total:number};
type TaxLine = {id:string;amount:number;discount:number;tax:number};
const record=(v:unknown):Record<string,unknown>|null=>v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;
const cents=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;

export function acceptedPricePresentation(snapshot:unknown, amounts:Amounts, items:Line[]){
 const source=record(snapshot), settings=record(source?.settings);
 if(!source||!settings||!["inclusive","exclusive"].includes(String(settings.displayMode))||
   !Object.values(amounts).every(cents)||!Array.isArray(source.lines)||!items.length) return null;
 const taxLines:TaxLine[]=[];
 for(const value of source.lines){
  const line=record(value);
  if(!line||typeof line.id!=="string"||!cents(line.amountCents)||!cents(line.discountCents)||!cents(line.taxCents))return null;
  taxLines.push({id:line.id,amount:line.amountCents,discount:line.discountCents,tax:line.taxCents});
 }
 if(new Set(taxLines.map(l=>l.id)).size!==taxLines.length||new Set(items.map(l=>l.id)).size!==items.length)return null;
 const used=new Set<string>();
 const lines=[];
 for(const item of items){
  if(!item.name||!Number.isSafeInteger(item.quantity)||item.quantity<=0)return null;
  const matches=taxLines.filter(l=>item.package?l.id.startsWith(`package:${item.id}:`):l.id===item.id);
  if(!matches.length||matches.some(l=>used.has(l.id)))return null;
  matches.forEach(l=>used.add(l.id));
  const net=matches.reduce((s,l)=>s+l.amount,0), discount=matches.reduce((s,l)=>s+l.discount,0), gross=net+discount;
  if(!Number.isSafeInteger(gross))return null;
  lines.push({...item,gross,discount,net,originalUnit:gross%item.quantity===0?gross/item.quantity:null,
   discountedUnit:net%item.quantity===0?net/item.quantity:null});
 }
 const delivery=taxLines.filter(l=>l.id==="delivery");
 if(delivery.length!==1||taxLines.some(l=>!used.has(l.id)&&l.id!=="delivery"))return null;
 const sum=(key:"amount"|"discount"|"tax")=>taxLines.reduce((s,l)=>s+l[key],0);
 const gross=lines.reduce((s,l)=>s+l.gross,0), deliveryGross=delivery[0].amount+delivery[0].discount;
 if(gross!==amounts.subtotal||deliveryGross!==amounts.delivery||sum("discount")!==amounts.discount||
   sum("tax")!==amounts.tax||sum("amount")+(settings.displayMode==="exclusive"?amounts.tax:0)!==amounts.total)return null;
 return {lines,totalSavings:amounts.discount,taxIncluded:settings.displayMode==="inclusive"};
}
