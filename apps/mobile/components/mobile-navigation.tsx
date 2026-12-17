import {StyleSheet} from "react-native";
import {useEffect,useRef,useState} from "react";
import {View} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {MobileTabBar} from "./mobile-tab-bar";
import {useGlobalSearchParams,usePathname,useRouter} from "expo-router";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {supabase} from "../lib/supabase";
import {mobileMe,MobileApiError} from "../lib/api";
import {preferences,type Experience} from "../lib/preferences";
import {activeDestination,destinations,destinationRoute,resolveTabAccess} from "../lib/destinations";
import {clearForWorkspaceChange,mobileMeQueryKey} from "../lib/queryState";
import {clearBookingDraftForWorkspace} from "../lib/bookingDraft";
import {deactivateIncomingMessageNotifications} from "../lib/deviceNotifications";
import {createThemedStyles} from "./theme-provider";

export function MobileNavigation({children}:{children:React.ReactNode}){
 const path=usePathname(),params=useGlobalSearchParams<{section?:string;view?:string}>(),router=useRouter(),client=useQueryClient(),s=useStyles();
 const previousUser=useRef<string|null|undefined>(undefined);
 const [user,setUser]=useState<string|null>(null),[choice,setChoice]=useState<{workspace:string|null;experience:string|null}|null>(null);
 const [validated,setValidated]=useState("");
 const active=activeDestination(path,params.section,params.view);
 useEffect(()=>{
  let live=true;
  void supabase.auth.getSession().then(({data})=>{if(live){previousUser.current=data.session?.user.id??null;setUser(previousUser.current);}});
  const {data}=supabase.auth.onAuthStateChange((_event,session)=>{const next=session?.user.id??null;if(previousUser.current!==undefined&&previousUser.current!==next)client.clear();previousUser.current=next;setUser(next);setValidated("");});
  return()=>{live=false;data.subscription.unsubscribe();};
 },[client]);
 const me=useQuery({queryKey:mobileMeQueryKey(user??undefined),queryFn:({signal})=>mobileMe(signal),enabled:!!user,retry:false});
 useEffect(()=>{
  if(user&&me.error instanceof MobileApiError&&me.error.status===401){
   void supabase.auth.signOut({scope:"local"}).then(()=>router.replace("/"));
  }
 },[user,me.error,router]);
 const signature=JSON.stringify([user,path,params.section,params.view]);
 useEffect(()=>{
  if(!active||!user||!me.data)return;
  let live=true;
  void (async()=>{
   const [saved,experience]=await Promise.all([preferences.workspace(),preferences.experience()]);
   const access=resolveTabAccess(me.data!.workspaces,path,active,saved,experience);
   if(!access){if(live){setValidated("denied");router.replace("/");}return;}
   const {workspace,experience:selected}=access;
   if(saved!==workspace.id){
    if(saved){clearBookingDraftForWorkspace(saved);void deactivateIncomingMessageNotifications([saved]).catch(()=>undefined);}
    clearBookingDraftForWorkspace(workspace.id);
    clearForWorkspaceChange(client);
    await preferences.setWorkspace(workspace.id);
   }
   if(selected!==experience){clearForWorkspaceChange(client);await preferences.setExperience(selected as Experience);}
   if(live){setChoice({workspace:workspace.id,experience:selected});setValidated(signature);}
  })().catch(()=>{if(live){setValidated("denied");router.replace("/");}});
  return()=>{live=false;};
 },[active,user,me.data,path,signature,client,router]);
 const workspace=me.data?.workspaces.find(w=>w.id===choice?.workspace);
 const tabs=workspace&&choice?.experience?destinations(workspace,choice.experience as Experience):[];
 const show=!!active&&!!user&&validated===signature&&!!workspace;
 return <View style={s.root}>{children}{show&&<SafeAreaView edges={["bottom"]} style={s.tabArea}><MobileTabBar tabs={tabs} active={active} onSelect={id=>{
  const route=destinationRoute(id,workspace!.id);
  if(route&&active!==id)router.replace(route as never);
 }}/></SafeAreaView>}{active&&user&&me.data&&validated!==signature&&<View style={s.guard}/>}</View>;
}
const useStyles=createThemedStyles(c=>StyleSheet.create({
 root:{flex:1,backgroundColor:c.background},tabArea:{backgroundColor:c.card},
 guard:{position:"absolute",top:0,right:0,bottom:0,left:0,backgroundColor:c.background}
}));
