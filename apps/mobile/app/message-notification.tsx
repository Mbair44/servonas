import {useEffect,useState} from "react";
import {SafeAreaView} from "react-native";
import {useRouter} from "expo-router";
import {useNavigation} from "../components/navigation-provider";
import {supabase} from "../lib/supabase";
import {mobileMe,MobileApiError} from "../lib/api";
import {readPendingMessage,clearPendingMessage,messageAccountAllowed} from "../lib/messageNotification";
import {canMessage,canUseExperience} from "../lib/destinations";
import {Screen,LoadingState,ErrorState} from "../components/mobile-ui";
import {ButtonAction} from "../components/foundation-ui";
export default function MessageNotification(){
 const router=useRouter(),{select,getSnapshot,state}=useNavigation(),[error,setError]=useState<string>(),[retry,setRetry]=useState(0);
 const restoring=state.phase==="restoring";
 useEffect(()=>{
  if(restoring)return;
  let live=true;
  const run=async()=>{
   const pending=await readPendingMessage(),{data:{session}}=await supabase.auth.getSession();
   if(!live)return;
   if(!pending){setError("This conversation is no longer available.");return;}
   if(!session){router.replace("/");return;}
   if(!messageAccountAllowed(pending,session.user.id)){await clearPendingMessage();setError("This conversation is unavailable for this account.");return;}
   try{
    const me=await mobileMe(),workspace=me.workspaces.find(w=>w.id===pending.target.businessId);
    if(!workspace||!canMessage(workspace)){await clearPendingMessage();if(live)setError("This conversation is unavailable or your access has changed.");return;}
    if(!live)return;
    const current=getSnapshot().experience;
    const experience=current&&canUseExperience(workspace,current)?current:canUseExperience(workspace,"office")?"office":"technician";
    if(!await select(workspace.id,experience)){await clearPendingMessage();if(live)setError("This conversation is unavailable or your access has changed.");return;}
    await clearPendingMessage();
    if(live)router.replace({pathname:"/messages/[businessId]",params:pending.target} as never);
   }catch(e){
    if(!live)return;
    if(e instanceof MobileApiError&&e.status===401){await supabase.auth.signOut({scope:"local"});router.replace("/");}
    else setError("Unable to open this conversation. Check your connection and try again.");
   }
  };
  void run().catch(()=>{if(live)setError("Unable to open this conversation.");});
  return()=>{live=false;};
 },[retry,router,select,getSnapshot,restoring]);
 return <SafeAreaView style={{flex:1}}><Screen>{error?<><ErrorState message={error} onRetry={()=>{setError(undefined);setRetry(n=>n+1);}}/><ButtonAction label="Return to workspaces" secondary onPress={()=>{void clearPendingMessage();router.replace("/");}}/></>:<LoadingState/>}</Screen></SafeAreaView>;
}
