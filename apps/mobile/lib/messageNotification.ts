import * as SecureStore from "expo-secure-store";
import {isNewMessageResponse} from "./bookingNotification";
import {bookingPendingAccountAllowed} from "@servonas/shared";
const key="servonas.message-notification.pending";
import {parseMessageTarget,type MessageTarget} from "./messageTarget";
export {parseMessageTarget} from "./messageTarget";
export type PendingMessage={target:MessageTarget;userId:string|null};
export async function rememberMessage(id:string,target:MessageTarget,userId:string|null){
 if(!await isNewMessageResponse(id))return false;
 await SecureStore.setItemAsync(key,JSON.stringify({target,userId} satisfies PendingMessage));return true;
}
export async function readPendingMessage():Promise<PendingMessage|null>{
 try{const raw=await SecureStore.getItemAsync(key);if(!raw)return null;const value=JSON.parse(raw),target=parseMessageTarget(value.target);
 return target&&(value.userId===null||typeof value.userId==="string")?{target,userId:value.userId}:null;}catch{return null;}
}
export function messageAccountAllowed(pending:PendingMessage,userId:string){return bookingPendingAccountAllowed(pending.userId,userId);}
export function clearPendingMessage(){return SecureStore.deleteItemAsync(key);}
