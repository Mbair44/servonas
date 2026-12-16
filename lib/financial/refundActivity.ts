type RefundRecord={id:string;amount_cents:number;status:string;reason:string|null;requested_at:string;completed_at:string|null};
type ReviewEvent={id:string;request_id:string;event:string;created_at:string;actor_id:string|null};
export type RefundActivityItem={key:string;kind:"refund"|"review";date:string;label:string;amount?:number;reason?:string|null;actor?:string|null};

export function refundActivity(records:RefundRecord[],events:ReviewEvent[]):RefundActivityItem[]{
 return [
  ...records.map(r=>({key:"refund:"+r.id,kind:"refund" as const,date:r.completed_at||r.requested_at,
   label:"Refund record · "+r.status.replaceAll("_"," "),amount:r.amount_cents,reason:r.reason})),
  ...events.map(e=>({key:"review:"+e.id,kind:"review" as const,date:e.created_at,label:"Review · "+e.event.replaceAll("_"," "),actor:e.actor_id}))
 ].sort((a,b)=>b.date.localeCompare(a.date)||a.key.localeCompare(b.key));
}
