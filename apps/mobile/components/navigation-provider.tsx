import {AppState} from "react-native";
import {createContext,useCallback,useContext,useEffect,useMemo,useRef,useSyncExternalStore} from "react";
import {useQueryClient} from "@tanstack/react-query";
import {supabase} from "../lib/supabase";
import {mobileMe,MobileApiError} from "../lib/api";
import {clearDashboardPreferences} from "../lib/dashboard-preference-storage";
import {preferences} from "../lib/preferences";
import {NavigationState} from "../lib/navigation-state";
import {clearBookingDraftForWorkspace} from "../lib/bookingDraft";
import {clearBookingViews} from "../lib/booking-list-state";
import {revokePreviousAccountNotifications} from "../lib/deviceNotifications";

const Context=createContext<NavigationState|null>(null);
export function NavigationProvider({children}:{children:React.ReactNode}){
 const client=useQueryClient(),previousUser=useRef<string|null|undefined>(undefined);
 const navigation=useMemo(()=>new NavigationState({
  authorize:async signal=>{
   try{return await mobileMe(signal);}
   catch(error){
    if(error instanceof MobileApiError&&error.status===401)void supabase.auth.signOut({scope:"local"});
    throw error;
   }
  },
  read:async()=>{const [workspace,experience]=await Promise.all([preferences.workspace(),preferences.experience()]);return {workspace,experience};},
  write:async selection=>{
   if(selection.workspaceId)await preferences.setWorkspace(selection.workspaceId);
   else await preferences.clear();
   if(selection.experience)await preferences.setExperience(selection.experience);
   else await preferences.clearExperience();
  },
  reset:(previous,next)=>{
   clearBookingViews();
   // Removing queries also cancels their retryers, including transports that ignore abort.
   void client.cancelQueries({queryKey:["tenant"]});
   client.removeQueries({queryKey:["tenant"]});
   if(previous!==next){
    if(previous){clearBookingDraftForWorkspace(previous);}
    if(next)clearBookingDraftForWorkspace(next);
   }
  }
 }),[client]);
 useEffect(()=>{
  let live=true;
  const accept=(id:string|null)=>{
   if(previousUser.current===id)return;
   const previous=previousUser.current;
   previousUser.current=id;
   clearBookingViews();
   if(previous&&previous!==id)void clearDashboardPreferences(previous,navigation.getSnapshot().workspaces.map(w=>w.id)).catch(()=>undefined);
   client.clear();
   void navigation.session(id).then(()=>{
    if(!id)return;
    // Run after the auth callback has returned and the workspace is verified.
    setTimeout(()=>{
     const snapshot=navigation.getSnapshot(),businessId=snapshot.workspaces[0]?.id;
     if(snapshot.userId===id&&snapshot.phase==="ready"&&businessId)void revokePreviousAccountNotifications(businessId);
    },0);
   });
  };
  const {data}=supabase.auth.onAuthStateChange((_event,session)=>{if(live)accept(session?.user.id??null);});
  void supabase.auth.getSession().then(({data})=>{if(live&&previousUser.current===undefined)accept(data.session?.user.id??null);});
  return()=>{live=false;data.subscription.unsubscribe();};
 },[client,navigation]);
 useEffect(()=>{
  let backgrounded=AppState.currentState==="background";
  const subscription=AppState.addEventListener("change",state=>{
   if(state==="background"){backgrounded=true;return;}
   if(state!=="active"||!backgrounded)return;
   backgrounded=false;
   const snapshot=navigation.getSnapshot();
   if(snapshot.userId&&snapshot.phase==="ready")void navigation.revalidate();
  });
  return()=>subscription.remove();
 },[navigation]);
 return <Context.Provider value={navigation}>{children}</Context.Provider>;
}
export function useNavigation(){
 const navigation=useContext(Context);
 if(!navigation)throw Error("Navigation provider is required");
 const state=useSyncExternalStore(navigation.subscribe,navigation.getSnapshot,navigation.getSnapshot);
 const workspace=state.workspaces.find(w=>w.id===state.workspaceId)??null;
 const select=useCallback((id:string,experience?:import("../lib/preferences").Experience|null)=>navigation.select(id,experience),[navigation]);
 const retry=useCallback(()=>{
  const snapshot=navigation.getSnapshot();
  return snapshot.phase==="error"&&snapshot.workspaceId?navigation.revalidate():navigation.session(snapshot.userId);
 },[navigation]);
 return {state,workspace,getSnapshot:navigation.getSnapshot,select,retry};
}
