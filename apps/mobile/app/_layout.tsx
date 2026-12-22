import {Stack,useRouter,useRootNavigationState} from "expo-router";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {StatusBar,Platform} from "react-native";
import {ThemeProvider,useAppTheme} from "../components/theme-provider";
import {NavigationProvider} from "../components/navigation-provider";
import {NotificationReadiness} from "../components/notification-readiness";
import {MobileNavigation} from "../components/mobile-navigation";
import {useEffect,useRef,useState} from "react";
import * as Notifications from "expo-notifications";
import {parseBookingNotification,foregroundPushBehavior} from "@servonas/shared";
import {ensureAndroidBookingChannel} from "../lib/androidNotificationChannels";
import {supabase} from "../lib/supabase";
import {rememberResponse} from "../lib/bookingNotification";
import {parseMessageTarget,rememberMessage} from "../lib/messageNotification";
Notifications.setNotificationHandler({handleNotification:async notification=>foregroundPushBehavior(Platform.OS,notification.request.content.data)});
export default function RootLayout(){
 useEffect(()=>{void ensureAndroidBookingChannel().catch(()=>console.warn("Android notification channel setup failed"));},[]);
 const [client]=useState(()=>new QueryClient({defaultOptions:{queries:{retry:1,staleTime:30_000}}}));
 return <QueryClientProvider client={client}><ThemeProvider><NavigationProvider><ThemedApp/></NavigationProvider></ThemeProvider></QueryClientProvider>;
}
function ThemedApp(){
 const {colors}=useAppTheme();
 return <><StatusBar barStyle={colors.background==="#101722"?"light-content":"dark-content"}/><NotificationNavigation><MobileNavigation><Stack screenOptions={{headerShown:false,contentStyle:{backgroundColor:colors.background}}}/></MobileNavigation></NotificationNavigation></>;
}
function NotificationNavigation({children}:{children:React.ReactNode}){
 const [ready,setReady]=useState(false);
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
   return queue.current;
  };
  const subscription=Notifications.addNotificationResponseReceivedListener(open);
  let live=true;
  void Notifications.getLastNotificationResponseAsync().then(response=>response?open(response):undefined)
   .catch(()=>undefined).finally(()=>{if(live)setReady(true);});
  return()=>{live=false;subscription.remove();};
 },[navigation?.key,router]);
 return <NotificationReadiness.Provider value={ready}>{children}</NotificationReadiness.Provider>;
}
