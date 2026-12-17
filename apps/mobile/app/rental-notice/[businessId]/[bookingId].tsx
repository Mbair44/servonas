import {StyleSheet} from "react-native";
import {createThemedStyles} from "../../../components/theme-provider";
import {SafeAreaView,Pressable,Text,View} from "react-native";
import {useLocalSearchParams,useRouter} from "expo-router";
import {useQuery} from "@tanstack/react-query";
import {mobileBookingNotice,mobileMe} from "../../../lib/api";
import {mobileMeQueryKey,tenantQueryKey} from "../../../lib/queryState";
import {Screen,LoadingState,ErrorState,StatusBadge} from "../../../components/mobile-ui";
function bookingDate(value:string,timezone:string,includeTime=false){
 try{
  const date=new Date(/^\d{4}-\d{2}-\d{2}$/.test(value)?value+"T12:00:00Z":value);
  if(Number.isNaN(date.getTime()))return "Date unavailable";
  return new Intl.DateTimeFormat("en-US",{dateStyle:"medium",...(includeTime?{timeStyle:"short" as const}:{}),
   timeZone:/^\d{4}-\d{2}-\d{2}$/.test(value)?"UTC":timezone}).format(date);
 }catch{return "Date unavailable";}
}
export default function RentalNotice(){
 const styles=useStyles();

 const {businessId,bookingId}=useLocalSearchParams<{businessId:string;bookingId:string}>(),router=useRouter();
 const me=useQuery({queryKey:mobileMeQueryKey(),queryFn:({signal})=>mobileMe(signal)});
 const detail=useQuery({queryKey:tenantQueryKey(me.data?.user.id??"pending",businessId,"booking-notice",bookingId),
  queryFn:({signal})=>mobileBookingNotice(businessId,"rental",bookingId,signal),enabled:!!me.data?.user.id&&!!businessId&&!!bookingId,retry:false,staleTime:0,refetchOnMount:"always"});
 const back=<Pressable onPress={()=>router.canGoBack()?router.back():router.replace("/")} style={styles.back}><Text style={styles.link}>‹ Back</Text></Pressable>;
 if(me.isLoading||detail.isLoading||detail.isFetching)return <SafeAreaView style={styles.safe}><LoadingState/></SafeAreaView>;
 if(me.isError||detail.isError||detail.data?.kind!=="rental")return <SafeAreaView style={styles.safe}><Screen>{back}<ErrorState message="Booking unavailable or access changed." onRetry={()=>{void me.refetch();void detail.refetch();}}/></Screen></SafeAreaView>;
 const d=detail.data;
 return <SafeAreaView style={styles.safe}><Screen refreshing={detail.isFetching} onRefresh={()=>detail.refetch()}>
  {back}<View style={styles.card}><Text style={styles.title}>Booking #{d.reference}</Text><Text style={styles.text}>{d.status}</Text><Text style={styles.text}>{d.customerName}</Text></View>
  <View style={styles.card}><Text style={styles.heading}>Schedule</Text><Text style={styles.text}>{d.eventDate?bookingDate(d.eventDate,d.timezone):"Date unavailable"}</Text>
   {(d.eventStartTime||d.eventEndTime)&&<Text style={styles.text}>{[d.eventStartTime,d.eventEndTime].filter(Boolean).join(" – ")}</Text>}
   {d.pickupDate&&<Text style={styles.text}>Pickup / end: {bookingDate(d.pickupDate,d.timezone,true)}</Text>}
   {d.deliveryAddress&&<Text style={styles.text}>Delivery: {d.deliveryAddress}</Text>}</View>
  <View style={styles.card}><Text style={styles.heading}>Rentals</Text>{d.packages.map((p,i)=><Text key={i} style={styles.text}>{p}</Text>)}
   {d.items.length?d.items.map((item,i)=><Text key={i} style={styles.text}>{item.quantity} × {item.name}</Text>):<Text style={styles.text}>No item details available.</Text>}</View>
  {d.totalCents!==null&&<View style={styles.card}><Text style={styles.heading}>Confirmed total</Text><Text style={styles.text}>{new Intl.NumberFormat("en-US",{style:"currency",currency:d.currency}).format(d.totalCents/100)}</Text></View>}
 </Screen></SafeAreaView>;
}
const useStyles=createThemedStyles((colors)=>StyleSheet.create({safe:{flex:1,backgroundColor:colors.background},back:{minHeight:44,justifyContent:"center" as const},link:{color:colors.blue,fontWeight:"700" as const},card:{backgroundColor:colors.card,borderRadius:16,borderWidth:1,borderColor:colors.border,padding:18,gap:8},title:{fontSize:26,fontWeight:"800" as const,color:colors.navy},heading:{fontSize:17,fontWeight:"800" as const,color:colors.navy},text:{fontSize:16,color:colors.navy,lineHeight:23}}));
