import {Stack,useRouter,useRootNavigationState} from "expo-router";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {StatusBar,useColorScheme} from "react-native";
import {useEffect,useRef,useState} from "react";
import * as Notifications from "expo-notifications";
import {parseBookingNotification} from "@servonas/shared";
import {supabase} from "../lib/supabase";
import {rememberResponse,isNewMessageResponse} from "../lib/bookingNotification";
Notifications.setNotificationHandler({handleNotification:async()=>({shouldShowBanner:true,shouldShowList:true,shouldPlaySound:false,shouldSetBadge:false})});
export default function RootLayout(){
 const [client]=useState(()=>new QueryClient({defaultOptions:{queries:{retry:1,staleTime:30_000}}}));
 const scheme=useColorScheme();
 return <QueryClientProvider client={client}><StatusBar barStyle={scheme==="dark"?"light-content":"dark-content"}/><NotificationNavigation/><Stack screenOptions={{headerShown:false}}/></QueryClientProvider>;
}
function NotificationNavigation(){
 const router=useRouter(),navigation=useRootNavigationState(),queue=useRef(Promise.resolve());
 useEffect(()=>{
  if(!navigation?.key)return;
  const open=(response:Notifications.NotificationResponse)=>{
   queue.current=queue.current.then(async()=>{
    const data=response.notification.request.content.data,id=response.notification.request.identifier;
    const target=parseBookingNotification(data);
    const {data:{session}}=await supabase.auth.getSession();
    if(target){
     if(!await rememberResponse(id,target,session?.user.id??null))return;
     router.replace(session?"/booking-notification":"/");
     return;
    }
    // Preserve Jira 97 message links and reject unknown booking versions.
    const message=data as {businessId?:unknown;conversationKey?:unknown;type?:unknown};
    if(message.type==="booking_confirmed"||typeof message.businessId!=="string"||
      typeof message.conversationKey!=="string"||!/^customer:[0-9a-fA-F-]{36}$/.test(message.conversationKey))return;
    if(!await isNewMessageResponse(id))return;
    if(!session){router.replace("/");return;}
    router.navigate({pathname:"/(office)/messages/[businessId]" as never,params:{businessId:message.businessId,conversationKey:message.conversationKey}} as never);
   }).catch(()=>undefined);
  };
  const subscription=Notifications.addNotificationResponseReceivedListener(open);
  void Notifications.getLastNotificationResponseAsync().then(response=>{if(response)open(response);}).catch(()=>undefined);
  return()=>subscription.remove();
 },[navigation?.key,router]);
 return null;
}
