import {StyleSheet} from "react-native";
import {createThemedStyles} from "../../components/theme-provider";
import {useState} from "react";
import {SafeAreaView,Text,View,Switch,Pressable} from "react-native";
import {useLocalSearchParams,useRouter} from "expo-router";
import {useQuery,useMutation,useQueryClient} from "@tanstack/react-query";
import {mobileBookingSettings,saveMobileBookingSettings,mobileMe} from "../../lib/api";
import {mobileMeQueryKey,tenantQueryKey} from "../../lib/queryState";
import {Screen,LoadingState,ErrorState} from "../../components/mobile-ui";
import {enableIncomingMessageNotifications} from "../../lib/deviceNotifications";
import type {BookingNotificationSettings} from "@servonas/shared";
export default function BookingSettings(){
 const styles=useStyles();

 const {businessId}=useLocalSearchParams<{businessId:string}>(),router=useRouter(),client=useQueryClient();
 const me=useQuery({queryKey:mobileMeQueryKey(),queryFn:({signal})=>mobileMe(signal)});
 const key=tenantQueryKey(me.data?.user.id??"pending",businessId,"booking-settings");
 const settings=useQuery({queryKey:key,queryFn:({signal})=>mobileBookingSettings(businessId,signal),enabled:!!me.data?.user.id,retry:false});
 const [message,setMessage]=useState("");
 const save=useMutation({mutationFn:(input:Partial<Pick<BookingNotificationSettings,"receiveNewBookings"|"privacyMode">>)=>saveMobileBookingSettings(businessId,input),
  onSuccess:async(data)=>{client.setQueryData(key,data);setMessage("Preferences saved.");},
  onError:()=>{setMessage("Preferences were not saved. Please try again.");void settings.refetch();}});
 const back=<Pressable onPress={()=>router.canGoBack()?router.back():router.replace("/")} style={styles.back}><Text style={styles.link}>‹ Back</Text></Pressable>;
 if(me.isLoading||settings.isLoading)return <SafeAreaView style={styles.safe}><LoadingState/></SafeAreaView>;
 if(me.isError||settings.isError||!settings.data)return <SafeAreaView style={styles.safe}><Screen>{back}<ErrorState message="Notification settings unavailable." onRetry={()=>{void me.refetch();void settings.refetch();}}/></Screen></SafeAreaView>;
 return <SafeAreaView style={styles.safe}><Screen>{back}<Text style={styles.title}>Booking notifications</Text>
 <View style={styles.card}><View style={styles.row}><Text style={styles.heading}>New Bookings</Text><Switch accessibilityLabel="New Bookings" value={settings.data.receiveNewBookings} disabled={save.isPending} onValueChange={value=>{setMessage("");save.mutate({receiveNewBookings:value});}}/></View>
 <Text style={styles.text}>Receive alerts for successfully confirmed bookings.</Text></View>
 <View style={styles.card}><Text style={styles.heading}>Notification previews</Text>
 <Text style={styles.text}>Detailed shows customer and booking information, including financial details when authorized.</Text>
 <Text style={styles.text}>Private shows a generic alert. Open Servonas to view details.</Text>
 {([false,true] as const).map(privateMode=><Pressable key={String(privateMode)} accessibilityRole="radio" accessibilityState={{checked:settings.data!.privacyMode===privateMode}} disabled={save.isPending}
 onPress={()=>{setMessage("");save.mutate({privacyMode:privateMode});}} style={styles.back}><Text style={styles.link}>{settings.data!.privacyMode===privateMode?"●":"○"} {privateMode?"Private":"Detailed"}</Text></Pressable>)}</View>
 <Pressable style={styles.back} onPress={()=>{void enableIncomingMessageNotifications(businessId).then(result=>setMessage(result.kind==="registered"?"Device registered.":result.message)).catch(()=>setMessage("Device registration failed."));}}><Text style={styles.link}>Enable notifications on this device</Text></Pressable>
 {message?<Text accessibilityLiveRegion="polite" style={styles.text}>{message}</Text>:null}
 </Screen></SafeAreaView>;
}
const useStyles=createThemedStyles((colors)=>StyleSheet.create({safe:{flex:1,backgroundColor:colors.background},back:{minHeight:44,justifyContent:"center" as const},link:{color:colors.blue,fontWeight:"700" as const},title:{fontSize:26,fontWeight:"800" as const,color:colors.navy},card:{backgroundColor:colors.card,borderRadius:16,borderWidth:1,borderColor:colors.border,padding:18,gap:8},row:{flexDirection:"row" as const,alignItems:"center" as const,justifyContent:"space-between" as const},heading:{fontSize:17,fontWeight:"800" as const,color:colors.navy},text:{fontSize:15,color:colors.muted,lineHeight:22}}));
