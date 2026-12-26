/** Prepare a revision-specific confirmation using a claimed, immutable snapshot.
 * Delivery is supplied by the caller. No scheduler or provider is enabled here. */
export function updatedConfirmationContent(snapshot:unknown,secureUrl:string){
 if(!snapshot||typeof snapshot!=="object")throw Error("Confirmation evidence unavailable.");
 const s=snapshot as Record<string,unknown>;
 const money=(v:unknown)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
 if(![s.totalCents,s.taxCents,s.discountCents,s.paidCents,s.balanceCents].every(money)||
   !Array.isArray(s.items)||!s.items.length||s.items.some(x=>!x||typeof x.name!=="string"||
    !Number.isSafeInteger(x.quantity)||x.quantity<1)||typeof s.bookingNumber!=="number"||
   !/^https:\/\//.test(secureUrl))throw Error("Confirmation evidence unavailable.");
 const format=(n:unknown)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(Number(n)/100);
 return {subject:`Updated booking #${s.bookingNumber}`,text:[
  `Your booking #${s.bookingNumber} was updated.`,"Final rental quantities:",
  ...s.items.map(x=>`${x.quantity} × ${x.name}`),`Discounts: ${format(s.discountCents)}`,
  `Sales tax: ${format(s.taxCents)}`,`Total: ${format(s.totalCents)}`,
  `Payments received: ${format(s.paidCents)}`,`Outstanding balance: ${format(s.balanceCents)}`,
  "Review payment authorization and collection timing in Manage Booking:",secureUrl
 ].join("\n")};
}

export function updatedConfirmationEligible(input:{event:any;booking:any;customer:any;latestRevisionId:string|null}){
 const {event:e,booking:b,customer:c,latestRevisionId}=input,s=e?.snapshot;
 return Boolean(e&&b&&c&&e.state==="claimed"&&e.business_id===b.business_id&&e.booking_id===b.id&&
  e.revision_id===latestRevisionId&&s?.customerId===b.customer_id&&b.customer_id===c.id&&c.business_id===b.business_id&&c.is_active===true&&
  c.preferred_contact_method==="email"&&c.marketing_email_status!=="unsubscribed"&&typeof c.email==="string"&&
  ["confirmed","paid","completed"].includes(b.status)&&s&&s.totalCents===b.total_cents&&
  s.paidCents===b.amount_paid_cents&&s.balanceCents===b.balance_due_cents&&
  s.taxCents===b.tax_cents&&s.discountCents===b.discount_cents);
}
