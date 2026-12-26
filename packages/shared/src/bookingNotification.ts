export type BookingNotificationTarget =
 | {type:"booking_confirmed";version:1;businessId:string;bookingId:string;serviceJobId?:never}
 | {type:"booking_confirmed";version:1;businessId:string;serviceJobId:string;bookingId?:never};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function parseBookingNotification(value:unknown):BookingNotificationTarget|null{
 if(!value||typeof value!=="object"||Array.isArray(value))return null;
 const v=value as Record<string,unknown>;
 if(!["booking_confirmed","payment_failed","booking_payment_authorized"].includes(String(v.type))||v.version!==1||typeof v.businessId!=="string"||!uuid.test(v.businessId))return null;
 if((v.type==="payment_failed"||v.type==="booking_payment_authorized")&&typeof v.bookingId!=="string")return null;
 const rental=typeof v.bookingId==="string"&&uuid.test(v.bookingId),service=typeof v.serviceJobId==="string"&&uuid.test(v.serviceJobId);
 if(rental===service||("bookingId" in v&&"serviceJobId" in v))return null;
 // Discard any unrecognized properties before storing or routing.
 return rental?{type:"booking_confirmed",version:1,businessId:v.businessId,bookingId:v.bookingId as string}
  :{type:"booking_confirmed",version:1,businessId:v.businessId,serviceJobId:v.serviceJobId as string};
}
export type BookingNotificationSettings={receiveNewBookings:boolean;managerEnabled:boolean;privacyMode:boolean};
export type MobileBookingNoticeDetail={
 kind:"rental";id:string;reference:string;status:string;customerName:string;eventDate:string|null;
 timezone:string;eventStartTime:string|null;eventEndTime:string|null;items:{name:string;quantity:number}[];packages:string[];
 deliveryAddress:string|null;pickupDate:string|null;jobId:string|null;totalCents:number|null;currency:string;
}|{kind:"service";id:string};

export function bookingPendingAccountAllowed(boundUserId:string|null,userId:string){
 return boundUserId===null||boundUserId===userId;
}
export function bookingDestination(target:BookingNotificationTarget,workspaces:readonly {id:string;availableCapabilities:readonly string[]}[]){
 const workspace=workspaces.find(w=>w.id===target.businessId);
 if(!workspace?.availableCapabilities.includes("operational_dashboard"))return null;
 return target.bookingId?{kind:"rental" as const,id:target.bookingId,businessId:target.businessId}:
  {kind:"service" as const,id:target.serviceJobId!,businessId:target.businessId};
}
