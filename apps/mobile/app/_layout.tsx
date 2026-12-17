import {Stack,useRouter,useRootNavigationState} from "expo-router";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {StatusBar} from "react-native";
import {ThemeProvider,useAppTheme} from "../components/theme-provider";
import {NavigationProvider} from "../components/navigation-provider";
import {MobileNavigation} from "../components/mobile-navigation";
import {useEffect,useRef,useState} from "react";
import * as Notifications from "expo-notifications";
import {parseBookingNotification} from "@servonas/shared";
import {supabase} from "../lib/supabase";
import {rememberResponse} from "../lib/bookingNotification";
import {parseMessageTarget,rememberMessage} from "../lib/messageNotification";
Notifications.setNotificationHandler({handleNotification:async()=>({shouldShowBanner:true,shouldShowList:true,shouldPlaySound:false,shouldSetBadge:false})});
export default function RootLayout(){
 const [client]=useState(()=>new QueryClient({defaultOptions:{queries:{retry:1,staleTime:30_000}}}));
 return <QueryClientProvider client={client}><ThemeProvider><NavigationProvider><ThemedApp/></NavigationProvider></ThemeProvider></QueryClientProvider>;
}
function ThemedApp(){
 const {colors}=useAppTheme();
 return <><StatusBar barStyle={colors.background==="#101722"?"light-content":"dark-content"}/><NotificationNavigation/><MobileNavigation><Stack screenOptions={{headerShown:false,contentStyle:{backgroundColor:colors.background}}}/></MobileNavigation></>;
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
    const message=parseMessageTarget(data);
    if(!message||!await rememberMessage(id,message,session?.user.id??null))return;
    router.replace(session?"/message-notification":"/");
   }).catch(()=>undefined);
  };
  const subscription=Notifications.addNotificationResponseReceivedListener(open);
  void Notifications.getLastNotificationResponseAsync().then(response=>{if(response)open(response);}).catch(()=>undefined);
  return()=>subscription.remove();
 },[navigation?.key,router]);
 return null;
}
