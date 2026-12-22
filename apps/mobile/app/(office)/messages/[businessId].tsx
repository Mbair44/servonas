import {useCallback,useEffect,useMemo,useState} from "react";
import {Alert,FlatList,Image,Keyboard,KeyboardAvoidingView,Modal,Platform,Pressable,RefreshControl,ScrollView,StyleSheet,Text,TextInput,TouchableWithoutFeedback,View} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {useFocusEffect,useLocalSearchParams,useRouter} from "expo-router";
import {useInfiniteQuery,useQuery,useQueryClient} from "@tanstack/react-query";
import {useNavigation} from "../../../components/navigation-provider";
import {createThemedStyles} from "../../../components/theme-provider";
import {MessageComposer} from "../../../components/message-composer";
import {EmptyState,ErrorState,LoadingState} from "../../../components/mobile-ui";
import {messageInbox,messageHistory,readConversation,sendOfficeMessage,sendNewMessage,messageMediaSource,relatedBookings} from "../../../lib/customer-messaging";
import {mobileCustomers} from "../../../lib/api";
import {tenantQueryKey,clearCustomerMessaging,isAccessDenied} from "../../../lib/queryState";
import {canMessage} from "../../../lib/destinations";

type Recipient={id:string;name:string;phone:string};
const phone=(value:string)=>{const d=value.replace(/\D/g,"");return d.length===10?"+1"+d:"+"+d;};
function relative(value:string){
 const minutes=Math.max(0,Math.floor((Date.now()-Date.parse(value))/60000));
 if(minutes<1)return "Now";if(minutes<60)return minutes+"m";
 if(minutes<1440)return Math.floor(minutes/60)+"h";
 if(minutes<2880)return "Yesterday";return new Date(value).toLocaleDateString();
}
function Media({businessId,id,open}:{businessId:string;id:string;open:()=>void}){
 const s=useStyles(),[source,setSource]=useState<Awaited<ReturnType<typeof messageMediaSource>>>();
 useEffect(()=>{let live=true;void messageMediaSource(businessId,id).then(v=>{if(live)setSource(v);}).catch(()=>undefined);return()=>{live=false;};},[businessId,id]);
 return <Pressable accessibilityRole="button" accessibilityLabel="Preview attachment" onPress={open} style={s.media}>
  {source?<Image alt="Message attachment" accessibilityLabel="Message attachment" source={source} resizeMode="cover" style={s.thumbnail}/>:<Text style={s.muted}>Attachment</Text>}
 </Pressable>;
}
export default function Messages(){
 const {businessId,conversationKey,customerId,customerPhone}=useLocalSearchParams<{businessId:string;conversationKey?:string;customerId?:string;customerPhone?:string}>();
 const router=useRouter(),{state,workspace}=useNavigation(),client=useQueryClient(),s=useStyles();
 useFocusEffect(useCallback(()=>()=>Keyboard.dismiss(),[]));
 const [denied,setDenied]=useState(false);
 useEffect(()=>{setDenied(false);},[state.userId,businessId]);
 const allowed=!denied&&state.phase==="ready"&&workspace?.id===businessId&&canMessage(workspace);
 const user=state.userId??"pending",key=(resource:string,id?:string)=>tenantQueryKey(user,businessId,resource,id);
 const [search,setSearch]=useState(""),[q,setQ]=useState(""),[unread,setUnread]=useState(false),[newMode,setNewMode]=useState(false);
 const [selected,setSelected]=useState<string|null>(null),[name,setName]=useState("Conversation"),[recipient,setRecipient]=useState<Recipient|null>(null);
 const [retryDraft,setRetryDraft]=useState<{body:string;revision:number}|null>(null);
 const [preview,setPreview]=useState<string|null>(null),[previewSource,setPreviewSource]=useState<Awaited<ReturnType<typeof messageMediaSource>>>();
 useEffect(()=>{const t=setTimeout(()=>setQ(search.trim()),250);return()=>clearTimeout(t);},[search]);
 useEffect(()=>{
  if(!allowed){setSelected(null);setRecipient(null);setNewMode(false);return;}
  if(customerId&&customerPhone){setRecipient({id:customerId,phone:customerPhone,name:"Customer"});setSelected("customer:"+customerId);setName("Customer");}
  else if(conversationKey&&/^(customer:[0-9a-f-]{36}|phone:\+[1-9]\d{7,14})$/i.test(conversationKey)){setSelected(conversationKey);setName("Conversation");}
 },[allowed,businessId,conversationKey,customerId,customerPhone]);
 const inbox=useInfiniteQuery({queryKey:key("conversations",JSON.stringify([q,unread])),enabled:allowed&&!selected&&!newMode,
  initialPageParam:"",queryFn:({pageParam,signal})=>messageInbox(businessId,q,unread,pageParam||undefined,signal),getNextPageParam:p=>p.nextCursor??undefined});
 const history=useInfiniteQuery({queryKey:key("conversation",selected??"none"),enabled:allowed&&!!selected&&!recipient,
  initialPageParam:"",queryFn:({pageParam,signal})=>messageHistory(businessId,selected!,pageParam||undefined,signal),getNextPageParam:p=>p.nextCursor??undefined,refetchInterval:selected?30_000:false});
 const customers=useInfiniteQuery({queryKey:key("message-customer-search",q),enabled:allowed&&newMode&&q.length>=2,initialPageParam:0,
  queryFn:({pageParam,signal})=>mobileCustomers(businessId,q,pageParam,signal),getNextPageParam:p=>p.nextOffset??undefined});
 const bookings=useQuery({queryKey:key("message-bookings",selected??"none"),enabled:allowed&&!!selected?.startsWith("customer:")&&!recipient,
  queryFn:({signal})=>relatedBookings(businessId,selected!.slice(9),signal)});
 useEffect(()=>{
  if([inbox.error,history.error,customers.error,bookings.error].some(isAccessDenied)){
   setDenied(true);clearCustomerMessaging(client,user,businessId);
   setSelected(null);setRecipient(null);setPreview(null);setNewMode(false);
  }
 },[inbox.error,history.error,customers.error,bookings.error,client,user,businessId]);
 const refresh=()=>{void client.invalidateQueries({queryKey:key("conversations").slice(0,4)});void client.invalidateQueries({queryKey:key("message-unread-count")});};
 useEffect(()=>{
  if(!allowed||!selected||recipient)return;
  void readConversation(businessId,selected).then(refresh).catch(()=>undefined);
  // Read state is recorded once when a conversation opens.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[allowed,businessId,selected,recipient]);
 useEffect(()=>{let live=true;setPreviewSource(undefined);if(preview&&allowed)void messageMediaSource(businessId,preview).then(v=>{if(live)setPreviewSource(v);}).catch(()=>undefined);return()=>{live=false;};},[preview,allowed,businessId]);
 const rows=useMemo(()=>inbox.data?.pages.flatMap(p=>p.items)??[],[inbox.data]);
 const messages=useMemo(()=>history.data?.pages.flatMap(p=>p.items)??[],[history.data]);
 function back(){Keyboard.dismiss();if(selected||newMode){setSelected(null);setRecipient(null);setRetryDraft(null);setNewMode(false);setSearch("");refresh();}else if(router.canGoBack())router.back();else router.replace("/");}
 if(!allowed)return <SafeAreaView style={s.safe}><EmptyState title="Access restricted" detail="Your account does not have permission to view customer messages. Contact your workspace administrator."/></SafeAreaView>;
 if(selected)return <SafeAreaView style={s.safe}><KeyboardAvoidingView style={s.flex} behavior={Platform.OS==="ios"?"padding":"height"}>
  <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}><View style={s.flex}>
  <View style={s.header}><Pressable style={s.touch} onPress={back}><Text style={s.link}>‹ Inbox</Text></Pressable><Text accessibilityRole="header" style={s.title}>{name}</Text></View>
  {!recipient&&bookings.data?.items.length?<ScrollView horizontal style={s.bookingStrip} contentContainerStyle={s.bookingRow}>{bookings.data.items.map(b=><Pressable key={b.id} style={s.chip} onPress={()=>{Keyboard.dismiss();router.push({pathname:"/(office)/bookings/[businessId]/[bookingId]" as never,params:{businessId,bookingId:b.id}} as never);}}><Text style={s.link}>Booking #{b.number} ›</Text></Pressable>)}</ScrollView>:null}
  {history.isLoading&&!recipient?<LoadingState/>:history.isError&&!recipient?<ErrorState message={history.error.message} onRetry={()=>void history.refetch()}/>:
   <FlatList style={s.flex} inverted maintainVisibleContentPosition={{minIndexForVisible:0,autoscrollToTopThreshold:80}} data={recipient?[]:messages} keyExtractor={m=>m.id} keyboardShouldPersistTaps="handled"
    onEndReached={()=>{if(history.hasNextPage&&!history.isFetchingNextPage)void history.fetchNextPage();}}
    renderItem={({item:m})=><View style={[s.bubble,m.direction==="outbound"&&s.out]}>
     <Text style={s.text}>{m.body||"Attachment"}</Text>
     {m.attachments.map(a=>a.processingStatus==="ready"?<Media key={a.id} businessId={businessId} id={a.id} open={()=>setPreview(a.id)}/>:<Text key={a.id} style={s.muted}>Attachment · {a.processingStatus}</Text>)}
     <Text style={[s.muted,["failed","undelivered"].includes(m.status)&&s.failure]}>{new Date(m.occurredAt).toLocaleString()} · {m.status}</Text>
     {["failed","undelivered"].includes(m.status)?<Text style={s.failure}>Delivery failed.</Text>:null}
     {m.direction==="outbound"&&["failed","undelivered"].includes(m.status)&&!!m.body?<Pressable style={s.touch} onPress={()=>Alert.alert("Compose again?","Confirm the provider marked this message failed. This creates a new send.",[{text:"Cancel",style:"cancel"},{text:"Compose",onPress:()=>setRetryDraft({body:m.body,revision:Date.now()})}])}><Text style={s.link}>Compose again</Text></Pressable>:null}
    </View>}
    ListEmptyComponent={<Text style={s.muted}>{recipient?"New conversation · "+recipient.phone:"No messages yet."}</Text>}/>}
  </View></TouchableWithoutFeedback>
  <MessageComposer key={selected+":"+(retryDraft?.revision??0)} initialText={retryDraft?.body} scope={selected} businessId={businessId} onSend={input=>recipient?sendNewMessage(businessId,recipient.id,recipient.phone,input):sendOfficeMessage(businessId,selected,input)}
   onSent={()=>{setRecipient(null);setRetryDraft(null);void history.refetch();refresh();}}/>
  <Modal visible={!!preview} transparent animationType="fade" onRequestClose={()=>setPreview(null)}><View style={s.overlay}>
   <Pressable style={s.touch} onPress={()=>setPreview(null)}><Text style={s.link}>Close preview</Text></Pressable>
   {previewSource?<Image alt="Attachment preview" accessibilityLabel="Attachment preview" source={previewSource} resizeMode="contain" style={s.fullImage}/>:null}
  </View></Modal>
 </KeyboardAvoidingView></SafeAreaView>;
 const customerItems=customers.data?.pages.flatMap(p=>p.items)??[];
 return <SafeAreaView style={s.safe}>
  <View style={s.header}><View style={[s.line,s.heading]}><Text accessibilityRole="header" style={s.title}>{newMode?"New conversation":"Messages"}</Text>
   <Pressable style={s.touch} onPress={()=>{if(newMode)back();else{setNewMode(true);setSearch("");}}}><Text style={s.link}>{newMode?"Cancel":"＋ New"}</Text></Pressable></View>
   <TextInput value={search} onChangeText={setSearch} placeholder={newMode?"Search existing customers":"Search name or phone"} placeholderTextColor={s.muted.color} style={s.input} accessibilityLabel="Search"/>
   {!newMode?<View style={s.line}>{[false,true].map(v=><Pressable key={String(v)} style={[s.chip,unread===v&&s.chosen]} onPress={()=>setUnread(v)}><Text style={s.link}>{v?"Unread":"All"}</Text></Pressable>)}</View>:null}
  </View>
  {newMode?<ScrollView contentContainerStyle={s.list} keyboardShouldPersistTaps="handled">
   {q.length<2?<Text style={s.muted}>Enter at least two characters.</Text>:customers.isLoading?<LoadingState/>:customers.isError?<ErrorState message={customers.error.message} onRetry={()=>void customers.refetch()}/>:!customerItems.length?<EmptyState title="No customers found" detail="Try another search."/>:customerItems.map(c=><Pressable key={c.id} style={s.card} disabled={!c.phone} onPress={()=>{if(!c.phone)return;Keyboard.dismiss();const p=phone(c.phone);setRecipient({id:c.id,name:c.displayName,phone:p});setSelected("customer:"+c.id);setName(c.displayName);setNewMode(false);}}><Text style={s.name}>{c.displayName}</Text><Text style={s.muted}>{c.phone??"No phone"}</Text></Pressable>)}
   {customers.hasNextPage?<Pressable style={s.touch} onPress={()=>void customers.fetchNextPage()}><Text style={s.link}>More customers</Text></Pressable>:null}
  </ScrollView>:inbox.isLoading?<LoadingState/>:inbox.isError?<ErrorState message={inbox.error.message} onRetry={()=>void inbox.refetch()}/>:<FlatList
   data={rows} keyExtractor={i=>i.key} contentContainerStyle={s.list} keyboardShouldPersistTaps="handled"
   refreshControl={<RefreshControl refreshing={inbox.isRefetching} onRefresh={()=>{void inbox.refetch();refresh();}}/>}
   onEndReached={()=>{if(inbox.hasNextPage&&!inbox.isFetchingNextPage)void inbox.fetchNextPage();}}
   ListEmptyComponent={<EmptyState title={unread?"No unread conversations":"No conversations"} detail="Try another search or start a conversation."/>}
   ListFooterComponent={inbox.hasNextPage?<Pressable style={s.touch} onPress={()=>void inbox.fetchNextPage()}><Text style={s.link}>Load more</Text></Pressable>:undefined}
   renderItem={({item:i})=><Pressable accessibilityRole="button" style={[s.card,s.line]} onPress={()=>{Keyboard.dismiss();setSelected(i.key);setName(i.displayName);}}>
    <View style={s.avatar}><Text style={s.link}>{i.displayName.split(/\s+/).slice(0,2).map(x=>x[0]).join("").toUpperCase()}</Text></View>
    <View style={s.flex}><Text style={s.name}>{i.displayName}</Text><Text numberOfLines={2} style={s.muted}>{i.latestPreview||"Attachment"}</Text></View>
    <View><Text style={s.muted}>{relative(i.latestAt)}</Text>{i.unreadCount>0?<Text style={s.link}>●</Text>:null}</View>
   </Pressable>}/>}
 </SafeAreaView>;
}
const useStyles=createThemedStyles(c=>StyleSheet.create({
 safe:{flex:1,backgroundColor:c.background},flex:{flex:1},header:{padding:20,gap:10},title:{fontSize:30,fontWeight:"800",color:c.navy},
 line:{flexDirection:"row",alignItems:"center",gap:12},heading:{justifyContent:"space-between"},touch:{minHeight:48,justifyContent:"center"},link:{color:c.blue,fontWeight:"800"},
 input:{minHeight:48,borderWidth:1,borderColor:c.border,borderRadius:13,paddingHorizontal:14,color:c.navy,backgroundColor:c.card},
 chip:{minHeight:44,justifyContent:"center",paddingHorizontal:14,borderWidth:1,borderColor:c.border,borderRadius:14,backgroundColor:c.card},
 chosen:{backgroundColor:c.softBlue,borderColor:c.blue},list:{paddingHorizontal:20,paddingBottom:20,gap:10},
 card:{backgroundColor:c.card,borderWidth:1,borderColor:c.border,borderRadius:18,padding:14,minHeight:70},
 avatar:{width:44,height:44,borderRadius:22,backgroundColor:c.softBlue,alignItems:"center",justifyContent:"center"},
 name:{color:c.navy,fontWeight:"800",fontSize:16},muted:{color:c.muted,fontSize:13},text:{color:c.navy,fontSize:16},
 bubble:{alignSelf:"flex-start",maxWidth:"86%",marginHorizontal:16,marginVertical:5,padding:12,borderRadius:16,backgroundColor:c.card,gap:5},
 out:{alignSelf:"flex-end",backgroundColor:c.softBlue},failure:{color:c.danger},media:{minHeight:48},thumbnail:{width:120,height:100,borderRadius:12},
 bookingStrip:{maxHeight:56},bookingRow:{paddingHorizontal:20,gap:8},overlay:{flex:1,backgroundColor:"#101722ee",justifyContent:"center",padding:20},
 fullImage:{width:"100%",height:"75%"}
}));
