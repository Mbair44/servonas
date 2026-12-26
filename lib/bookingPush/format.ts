export type BookingPushSnapshot={notificationType?:"booking_payment_received"|"booking_payment_authorized";businessName?:string;customerName?:string|null;bookingReference?:string|number|null;eventDate?:string|null;startsAt?:string|null;timeZone?:string|null;items?:{name?:string;quantity?:number}[];package?:unknown;serviceName?:string|null;totalCents?:number|null;amountCents?:number|null;currency?:string};
export type BookingPushContext={businessId:string;bookingId:string|null;serviceJobId:string|null;snapshot:BookingPushSnapshot;financial:boolean;privacy:boolean};
export function bookingPushData(c:BookingPushContext){
 return {type:c.snapshot.notificationType==="booking_payment_authorized"?"booking_payment_authorized":"booking_confirmed",version:1,businessId:c.businessId,...(c.bookingId?{bookingId:c.bookingId}:{serviceJobId:c.serviceJobId})};
}
export function formatBookingPush(c:BookingPushContext){
 if(c.snapshot.notificationType==="booking_payment_authorized")return {title:"Automatic payment authorized",body:"A customer authorized automatic payment. Open the booking to review.",data:bookingPushData(c)};
 if(c.snapshot.notificationType==="booking_payment_received"){
  const s=c.snapshot,title=`Payment received — ${s.businessName||"Your workspace"}`;
  let amount="";
  if(!c.privacy&&c.financial&&typeof s.amountCents==="number"&&Number.isFinite(s.amountCents)&&s.currency){
   try{amount=new Intl.NumberFormat("en-US",{style:"currency",currency:s.currency}).format(s.amountCents/100)+" received";}catch{}
  }
  const reference=!c.privacy&&s.bookingReference!=null?` for booking #${s.bookingReference}`:"";
  return {title,body:`${amount||"A payment was received"}${reference}.`,data:bookingPushData(c)};
 }
 const s=c.snapshot,title=`New Booking — ${s.businessName||"Your workspace"}`;
 if(c.privacy)return {title,body:"A new booking has been confirmed.",data:bookingPushData(c)};
 const pkg=s.package as {name?:string;bundleName?:string;packageName?:string;packages?:{name?:string}[]}|null;
 const names=[pkg?.name||pkg?.bundleName||pkg?.packageName,...(pkg?.packages??[]).map(p=>p.name),...(s.items??[]).map(i=>i.name),s.serviceName].filter(Boolean);
 const summary=[...new Set(names)].join(", ")||"a booking";
 let date="";const raw=s.eventDate||s.startsAt;
 if(raw){const d=new Date(s.eventDate?`${s.eventDate.slice(0,10)}T12:00:00Z`:raw);if(!Number.isNaN(d.valueOf())){try{date=new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",timeZone:s.eventDate?"UTC":s.timeZone||"UTC"}).format(d);}catch{}}}
 let total="";if(c.financial&&typeof s.totalCents==="number"&&Number.isFinite(s.totalCents)&&s.currency){try{total=` Total: ${new Intl.NumberFormat("en-US",{style:"currency",currency:s.currency}).format(s.totalCents/100)}.`;}catch{}}
 const reference=c.bookingId&&s.bookingReference!=null?`Booking #${s.bookingReference}`:c.serviceJobId?`Service booking #${c.serviceJobId.slice(0,8)}`:"";
 return {title,body:`${s.customerName||"A customer"} booked ${summary}${date?` for ${date}`:""}.${total}${reference?`\n\n${reference}`:""}`,data:bookingPushData(c)};
}
