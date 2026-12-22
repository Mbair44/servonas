import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import * as Crypto from "expo-crypto";
import { Platform } from "react-native";
import { supabase } from "./supabase";

const baseUrl=process.env.EXPO_PUBLIC_API_BASE_URL?.replace(/\/$/,"");
export type NotificationRegistration={kind:"registered"}|{kind:"denied"|"unsupported"|"unavailable";message:string};
const installationKey="servonas.push.installation-id";
async function installationId(){let value=await SecureStore.getItemAsync(installationKey);if(!value){value=Crypto.randomUUID().replace(/-/g,"");await SecureStore.setItemAsync(installationKey,value);}return value;}
async function api(businessId:string,method:"POST"|"DELETE",expoPushToken?:string,mode?:"handoff"|"revoke"){
 if(!baseUrl)throw new Error("Mobile API URL is not configured.");
 const {data:{session}}=await supabase.auth.getSession();if(!session)throw new Error("Your session has expired.");
 const response=await fetch(`${baseUrl}/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/devices`,{method,headers:{Authorization:`Bearer ${session.access_token}`,"content-type":"application/json"},body:JSON.stringify(expoPushToken?{expoPushToken,installationId:await installationId(),...(mode==="handoff"?{handoff:true}:mode==="revoke"?{revokeOnly:true}:{})}: {})});
 if(!response.ok)throw new Error("Notification registration could not be updated.");
}
export async function enableIncomingMessageNotifications(businessId:string):Promise<NotificationRegistration>{
 if(Platform.OS!=="ios"&&Platform.OS!=="android")return {kind:"unsupported",message:"Notifications are not available on this device."};
 // Expo Go is deliberately not presented as production-push capable. Use a
 // development build or TestFlight build with an EAS project identifier.
 if(Constants.executionEnvironment==="storeClient")return {kind:"unsupported",message:"Use a Servonas development build or TestFlight to enable push notifications."};
 try{
 if(Platform.OS==="android"&&!await Notifications.getNotificationChannelAsync("default"))
  await Notifications.setNotificationChannelAsync("default",{name:"Default",importance:Notifications.AndroidImportance.DEFAULT});
 const current=await Notifications.getPermissionsAsync();
 const permission=current.granted?current:await Notifications.requestPermissionsAsync();
 if(!permission.granted)return {kind:"denied",message:"Notification permission was not granted."};
 const projectId=Constants.easConfig?.projectId??Constants.expoConfig?.extra?.eas?.projectId??process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
 if(!projectId)return {kind:"unavailable",message:"Push credentials are not configured for this build."};
 const token=(await Notifications.getExpoPushTokenAsync({projectId})).data;await api(businessId,"POST",token,"handoff");return {kind:"registered"};}
 catch{return {kind:"unavailable",message:"This device could not be registered for notifications."};}
}
export async function deactivateIncomingMessageNotifications(businessIds:string[]){
 await Promise.allSettled(businessIds.map((businessId)=>api(businessId,"DELETE")));
}
export function watchIncomingMessagePushToken(businessId:string){
 return Notifications.addPushTokenListener(()=>{
  const projectId=Constants.easConfig?.projectId??Constants.expoConfig?.extra?.eas?.projectId??process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
  if(projectId)void Notifications.getExpoPushTokenAsync({projectId}).then(token=>api(businessId,"POST",token.data)).catch(()=>undefined);
 });
}


// Revoke another account's registration without opting this account into notifications.
// Offline failure is safe for message content because push previews are generic.
export async function revokePreviousAccountNotifications(businessId:string){
 try{
  if(Platform.OS!=="android"&&Platform.OS!=="ios")return;
  if(!await SecureStore.getItemAsync(installationKey))return;
  if(!(await Notifications.getPermissionsAsync()).granted)return;
  const projectId=Constants.easConfig?.projectId??Constants.expoConfig?.extra?.eas?.projectId;
  if(!projectId)return;
  const token=(await Notifications.getExpoPushTokenAsync({projectId})).data;
  await api(businessId,"POST",token,"revoke");
 }catch{/* Retry on the next authenticated workspace entry. */}
}
