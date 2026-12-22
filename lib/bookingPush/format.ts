export type BookingPushSnapshot={notificationType?:"booking_payment_received";businessName?:string;customerName?:string|null;bookingReference?:string|number|null;eventDate?:string|null;startsAt?:string|null;timeZone?:string|null;items?:{name?:string;quantity?:number}[];package?:unknown;serviceName?:string|null;totalCents?:number|null;amountCents?:number|null;currency?:string};
export type BookingPushContext={businessId:string;bookingId:string|null;serviceJobId:string|null;snapshot:BookingPushSnapshot;financial:boolean;privacy:boolean};
export function bookingPushData(c:BookingPushContext){
 return {type:"booking_confirmed",version:1,businessId:c.businessId,...(c.bookingId?{bookingId:c.bookingId}:{serviceJobId:c.serviceJobId})};
}
// Device notifications may outlive a session. Keep all business, customer and
// financial details behind the authenticated in-app destination.
export function formatBookingPush(c:BookingPushContext){
 return {title:"Servonas",body:"New activity. Open Servonas to view.",data:bookingPushData(c)};
}
