export function invoiceDisplayStatus(status:string,paid:number,refunded:number){
 if(["draft","void","uncollectible"].includes(status))return status;
 if(paid>0&&refunded>=paid)return "refunded";
 if(refunded>0)return "partially_refunded";
 return status;
}
export function canVoidInvoicePayment(payment:{id:string;invoice_id:string|null;provider:string;status:string;refunded_amount_cents:number},
 invoiceId:string,reconciled:boolean,refunds:{payment_id:string;status:string}[]){
 return reconciled&&payment.invoice_id===invoiceId&&payment.provider==="offline"&&payment.status==="succeeded"&&
  payment.refunded_amount_cents===0&&!refunds.some(r=>r.payment_id===payment.id&&["pending","requires_action","succeeded"].includes(r.status));
}
