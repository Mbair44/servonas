import {useQuery,useQueryClient} from "@tanstack/react-query";
import {unreadConversations} from "../lib/customer-messaging";
import {tenantQueryKey,clearCustomerMessaging,isAccessDenied} from "../lib/queryState";
import {StyleSheet,View} from "react-native";
import {useEffect,useRef} from "react";
import {SafeAreaView} from "react-native-safe-area-context";
import {useGlobalSearchParams,usePathname,useRouter} from "expo-router";
import {activeDestination,destinations,destinationRoute,canUseExperience,routeWorkspace} from "../lib/destinations";
import {eligibleExperience} from "../lib/navigation-state";
import {MobileTabBar} from "./mobile-tab-bar";
import {useNavigation} from "./navigation-provider";
import {createThemedStyles} from "./theme-provider";

export function MobileNavigation({children}:{children:React.ReactNode}){
 const path=usePathname(),params=useGlobalSearchParams<{section?:string;view?:string}>(),router=useRouter(),s=useStyles();
 const {state,workspace,select}=useNavigation();
 const queryClient=useQueryClient();
 const active=activeDestination(path,params.section,params.view);
 const target=routeWorkspace(path);
 const routeAttempt=useRef("");
 const tabs=workspace&&state.experience?destinations(workspace,state.experience):[];
 const tabAllowed=!active||tabs.some(d=>d.id===active&&d.available);
 const matches=!!workspace&&(!target||workspace.id===target.id)&&
  (!target?.experience||state.experience===target.experience)&&tabAllowed;
 const targetId=target?.id,required=target?.experience;
 useEffect(()=>{
  if(!targetId||state.phase!=="ready"||matches||!state.userId)return;
  const key=JSON.stringify([path,state.userId]);
  if(routeAttempt.current===key)return;
  routeAttempt.current=key;
  const next=state.workspaces.find(w=>w.id===targetId);
  const experience=next&&(required??eligibleExperience(next,state.experience));
  if(!next||!experience||!canUseExperience(next,experience)||
    (active&&!destinations(next,experience).some(d=>d.id===active&&d.available))){
   router.replace("/");return;
  }
  void select(targetId,experience).then(ok=>{if(!ok)router.replace("/");});
 },[targetId,required,path,active,state.phase,state.userId,state.workspaces,state.experience,matches,select,router]);
 useEffect(()=>{if(matches||!targetId)routeAttempt.current="";},[matches,targetId]);
 useEffect(()=>{if(targetId&&(state.phase==="signed-out"||state.phase==="error"))router.replace("/");},[targetId,state.phase,router]);
 const unread=useQuery({queryKey:tenantQueryKey(state.userId??"pending",workspace?.id??"none","message-unread-count"),
  queryFn:({signal})=>unreadConversations(workspace!.id,signal),enabled:state.phase==="ready"&&!!workspace&&!!state.userId&&!!state.experience&&destinations(workspace,state.experience).some(t=>t.id==="messages"&&t.available),
  refetchInterval:30000,retry:false,staleTime:0});
 useEffect(()=>{
  if(state.userId&&workspace&&isAccessDenied(unread.error))clearCustomerMessaging(queryClient,state.userId,workspace.id);
 },[queryClient,state.userId,workspace,unread.error]);
 const show=!!active&&state.phase==="ready"&&matches&&!!workspace;
 const guard=!!target&&(state.phase!=="ready"||!matches);
 return <View style={s.root}>{children}{show&&<SafeAreaView edges={["bottom"]} style={s.tabArea}>
  <MobileTabBar tabs={tabs} active={active} unreadCount={unread.isError?0:unread.data?.count??0} onSelect={id=>{
   const route=destinationRoute(id,workspace!.id);
   if(route&&active!==id)router.replace(route as never);
  }}/>
 </SafeAreaView>}{guard&&<View style={s.guard}/>}</View>;
}
const useStyles=createThemedStyles(c=>StyleSheet.create({
 root:{flex:1,backgroundColor:c.background},tabArea:{backgroundColor:c.card},
 guard:{position:"absolute",top:0,right:0,bottom:0,left:0,backgroundColor:c.background}
}));
