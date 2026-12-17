import * as SecureStore from "expo-secure-store";
import {parseBookingNotification,bookingPendingAccountAllowed,type BookingNotificationTarget} from "@servonas/shared";
const pendingKey="servonas.booking-notification.pending",lastKey="servonas.notification.last-response";
type Pending={target:BookingNotificationTarget;responseId:string;userId:string|null};
export async function readPendingBooking():Promise<Pending|null>{
 try{const raw=await SecureStore.getItemAsync(pendingKey);if(!raw)return null;
  const value=JSON.parse(raw),target=parseBookingNotification(value.target);
  return target&&typeof value.responseId==="string"&&(value.userId===null||typeof value.userId==="string")?{...value,target}:null;
 }catch{return null;}
}
export async function clearPendingBooking(){await SecureStore.deleteItemAsync(pendingKey);}
export async function rememberResponse(responseId:string,target:BookingNotificationTarget,userId:string|null){
 if(await SecureStore.getItemAsync(lastKey)===responseId)return false;
 await SecureStore.setItemAsync(pendingKey,JSON.stringify({target,responseId,userId} satisfies Pending));
 await SecureStore.setItemAsync(lastKey,responseId);
 return true;
}
export async function isNewMessageResponse(responseId:string){
 if(await SecureStore.getItemAsync(lastKey)===responseId)return false;
 await SecureStore.setItemAsync(lastKey,responseId);return true;
}
export function pendingAccountAllowed(pending:Pending,userId:string){return bookingPendingAccountAllowed(pending.userId,userId);}
