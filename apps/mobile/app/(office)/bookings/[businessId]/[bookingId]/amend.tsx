import {useState} from "react";
import {Alert,Pressable,SafeAreaView,StyleSheet,Text,TextInput,View,Switch} from "react-native";
import {useLocalSearchParams,useRouter} from "expo-router";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {useNavigation} from "../../../../../components/navigation-provider";
import {createThemedStyles} from "../../../../../components/theme-provider";
import {ErrorState,LoadingState,Screen} from "../../../../../components/mobile-ui";
import {supabase} from "../../../../../lib/supabase";

type Item={id:string;inventoryItemId:string;name:string;quantity:number};
type Catalog={id:string;name:string;daily_price_cents:number};
type Editor={reviewReasons?:string[];items:Item[];catalog:Catalog[]};
const base=process.env.EXPO_PUBLIC_API_BASE_URL||"";
const money=(c:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(c/100);
async function request(businessId:string,bookingId:string,body?:unknown){
 const {data:{session}}=await supabase.auth.getSession();
 if(!base||!session)throw Error("Sign in again to continue.");
 const response=await fetch(`${base.replace(/\/$/,"")}/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/bookings/${encodeURIComponent(bookingId)}/amendments`,{
  method:body?"POST":"GET",headers:{Authorization:`Bearer ${session.access_token}`,"content-type":"application/json"},
  body:body?JSON.stringify(body):undefined,cache:"no-store"});
 const result=await response.json();
 if(!response.ok||!result?.data)throw Error(result?.error?.message??"Amendment unavailable.");
 return result.data;
}
export default function AmendBooking(){
 const {businessId,bookingId}=useLocalSearchParams<{businessId:string;bookingId:string}>();
 const router=useRouter(),{state,workspace}=useNavigation(),styles=useStyles(),client=useQueryClient();
 const allowed=state.phase==="ready"&&workspace?.id===businessId&&["owner","admin"].includes(workspace.membershipRole);
 const editor=useQuery<Editor>({queryKey:["booking-amendment-editor",state.userId,businessId,bookingId],
  queryFn:()=>request(businessId,bookingId),enabled:allowed,retry:false});
 const [removed,setRemoved]=useState<Record<string,number>>({}),[added,setAdded]=useState<Record<string,number>>({});
 const [reason,setReason]=useState(""),[discount,setDiscount]=useState("0"),[search,setSearch]=useState("");
 const [discountAuthorized,setDiscountAuthorized]=useState(false);
 const [preview,setPreview]=useState<any>(null),[proposal,setProposal]=useState<any>(null);
 const [notifyCustomer,setNotifyCustomer]=useState(false);
 const [accepted,setAccepted]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [key,setKey]=useState(()=>`mobile-amend:${Date.now()}:${Math.random().toString(36).slice(2)}`);
 const reset=()=>{setPreview(null);setProposal(null);setAccepted(false);setNotifyCustomer(false);setKey(`mobile-amend:${Date.now()}:${Math.random().toString(36).slice(2)}`);};
 const payload=()=>({removals:Object.entries(removed).filter(([,q])=>q>0).map(([bookingItemId,quantity])=>({bookingItemId,quantity})),
  additions:Object.entries(added).filter(([,q])=>q>0).map(([inventoryItemId,quantity])=>({inventoryItemId,quantity})),
  discountBasisPoints:Number(discount),discountAuthorized,reason:reason.trim()});
 const act=async(action:"preview"|"propose"|"accept"|"commit")=>{
  setBusy(true);setError("");
  try{
   const data=await request(businessId,bookingId,action==="preview"?{action,...payload()}:
    action==="propose"?{action,...payload(),displayedSummaryHash:preview.displayedSummaryHash,idempotencyKey:key}:
    action==="accept"?{action,revisionId:proposal.revisionId,displayedSummaryHash:preview.displayedSummaryHash,
     customerAcceptanceRecorded:true,reason:reason.trim()}:{action,amendmentId:proposal.amendmentId,revisionId:proposal.revisionId,notifyCustomer});
   if(action==="preview")setPreview(data);
   if(action==="propose")setProposal(data);
   if(action==="accept")setAccepted(true);
   if(action==="commit"){await client.invalidateQueries({queryKey:["booking-amendment-editor"]});await client.invalidateQueries({queryKey:[state.userId]});
    Alert.alert("Amendment committed","The booking and financial records were updated.");router.back();}
  }catch(e){setError(e instanceof Error?e.message:"Request failed. Verify the amendment before retrying.");}
  finally{setBusy(false);}
 };
 const button=(label:string,fn:()=>void,disabled=false)=><Pressable accessibilityRole="button" disabled={busy||disabled}
  onPress={fn} style={[styles.button,(busy||disabled)&&styles.disabled]}><Text style={styles.buttonText}>{label}</Text></Pressable>;
 const quantity=(name:string,value:number,max:number,change:(n:number)=>void)=><View key={name} style={styles.row}>
  <Text style={styles.text}>{name} · {value}</Text><View style={styles.controls}>
   {button("−",()=>change(Math.max(0,value-1)),value===0||!!preview)}
   {button("+",()=>change(Math.min(max,value+1)),value>=max||!!preview)}</View></View>;
 if(!allowed)return <SafeAreaView style={styles.safe}><Screen><Text style={styles.text}>Access unavailable.</Text></Screen></SafeAreaView>;
 return <SafeAreaView style={styles.safe}><Screen>
  {button("Back",()=>router.back())}<Text style={styles.title}>Edit rental items</Text>
  {editor.isLoading?<LoadingState/>:editor.isError?<ErrorState message={(editor.error as Error).message} onRetry={()=>void editor.refetch()}/>:null}
  {editor.data?.reviewReasons?.length?<View><Text style={styles.title}>Review required before editing</Text>
   {editor.data.reviewReasons.map(reason=><Text key={reason} style={styles.text}>{reason}</Text>)}</View>:null}
  {editor.data&&<>
   <Text style={styles.title}>Remove or reduce</Text>
   {editor.data.items.map(x=>quantity(x.name+" (remove)",removed[x.id]??0,x.quantity,n=>{setRemoved(v=>({...v,[x.id]:n}));reset();}))}
   <Text style={styles.title}>Add or replace</Text>
   <TextInput style={styles.input} placeholder="Search catalog" value={search} onChangeText={setSearch}/>
   {editor.data.catalog.filter(x=>x.name.toLowerCase().includes(search.toLowerCase())).slice(0,50).map(x=>quantity(x.name,added[x.id]??0,10000,n=>{setAdded(v=>({...v,[x.id]:n}));reset();}))}
   <TextInput style={styles.input} placeholder="Discount basis points" keyboardType="number-pad" value={discount} editable={!preview} onChangeText={v=>{setDiscount(v);setDiscountAuthorized(false);}}/>
   {Number(discount)>0&&<View style={styles.controls}><Switch value={discountAuthorized} disabled={!!preview} onValueChange={setDiscountAuthorized}/><Text style={styles.text}>I authorize this discount</Text></View>}
   <TextInput style={styles.input} placeholder="Reason and customer acceptance notes" value={reason} editable={!accepted} onChangeText={setReason}/>
   {!preview&&button("Review financial changes",()=>void act("preview"),Boolean(editor.data?.reviewReasons?.length)||!reason.trim()||(Number(discount)>0&&!discountAuthorized)||(!Object.values(removed).some(x=>x>0)&&!Object.values(added).some(x=>x>0)))}
   {preview&&<>
    <Text style={styles.title}>Review revised price</Text>
    <Text style={styles.text}>Original total {money(preview.summary.original.totalCents)}</Text>
    <Text style={styles.text}>Revised subtotal {money(preview.summary.revised.subtotalCents)}</Text>
    <Text style={styles.text}>Revised discount {money(preview.summary.revised.discountCents)}</Text>
    <Text style={styles.text}>Revised tax {money(preview.summary.revised.taxCents)}</Text>
    <Text style={styles.text}>Revised total {money(preview.summary.revised.totalCents)}</Text>
    <Text style={styles.text}>Remaining balance {money(preview.summary.revised.balanceDueCents)}</Text>
    {!proposal&&button("Save proposal",()=>void act("propose"))}
    {proposal&&!accepted&&button("Record customer acceptance",()=>Alert.alert("Confirm acceptance","Record only after the customer has accepted this displayed price.",[
     {text:"Cancel",style:"cancel"},{text:"Record",onPress:()=>void act("accept")}]),!reason.trim())}
    {accepted&&<><View style={styles.controls}><Switch value={notifyCustomer} disabled={busy} onValueChange={setNotifyCustomer}/><Text style={styles.text}>Request updated customer confirmation</Text></View>{button("Commit amendment",()=>void act("commit"))}</>}
    {!proposal&&button("Edit selection",reset)}
   </>}
   {!!error&&<Text accessibilityRole="alert" style={styles.text}>{error}</Text>}
  </>}
 </Screen></SafeAreaView>;
}
const useStyles=createThemedStyles(c=>StyleSheet.create({safe:{flex:1,backgroundColor:c.background},
 title:{fontSize:19,fontWeight:"700",color:c.navy,marginVertical:10},text:{fontSize:15,color:c.navy},
 row:{paddingVertical:6},controls:{flexDirection:"row",gap:8},button:{backgroundColor:c.blue,padding:10,borderRadius:8,marginVertical:4},
 buttonText:{color:"#fff",fontWeight:"700"},disabled:{opacity:0.45},input:{borderWidth:1,borderColor:c.muted,color:c.navy,padding:10,marginVertical:5,borderRadius:8}}));
