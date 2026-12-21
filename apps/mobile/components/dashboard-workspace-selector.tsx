import {useState} from "react";
import {Modal,Pressable,StyleSheet,Text,View,ScrollView} from "react-native";
import {useRouter} from "expo-router";
import {useNavigation} from "./navigation-provider";
import {useAppTheme,createThemedStyles} from "./theme-provider";
import {canUseExperience} from "../lib/destinations";
import type {Experience} from "../lib/preferences";
import {DashboardButton} from "./dashboard-ui";

export function DashboardWorkspaceSelector({visible,onClose}:{visible:boolean;onClose:()=>void}){
 const {state,workspace,select,getSnapshot}=useNavigation(),router=useRouter(),s=useStyles(),{colors}=useAppTheme();
 const [error,setError]=useState<string|null>(null),[pending,setPending]=useState(false);
 const choose=async(id:string,experience?:Experience)=>{
  if(pending)return;
  setPending(true);setError(null);
  const ok=await select(id,experience);
  setPending(false);
  if(!ok){setError("Access changed. Please select an available workspace.");return;}
  const current=getSnapshot();
  const selected=current.experience;
  onClose();
  if(selected)router.replace({pathname:selected==="office"?"/office/[businessId]":"/technician/[businessId]",params:{businessId:id}} as never);
 };
 return <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}><View style={s.backdrop}><View style={s.sheet}>
 <Text accessibilityRole="header" style={s.title}>Switch workspace</Text>
 <ScrollView>{state.workspaces.map(w=><Pressable key={w.id} accessibilityRole="button" disabled={pending} onPress={()=>void choose(w.id)} style={s.row}><Text style={s.text}>{w.displayName}{workspace?.id===w.id?" · Current":""}</Text></Pressable>)}
 {workspace?<><Text style={s.title}>Experience</Text>{(["office","technician"] as const).filter(e=>canUseExperience(workspace,e)).map(e=><Pressable key={e} accessibilityRole="button" disabled={pending} onPress={()=>void choose(workspace.id,e)} style={s.row}><Text style={s.text}>{e==="office"?"Office":"Technician"}{state.experience===e?" · Current":""}</Text></Pressable>)}</>:null}</ScrollView>
 {error?<Text style={{color:colors.danger}}>{error}</Text>:null}<DashboardButton label="Cancel" onPress={onClose}/>
 </View></View></Modal>;
}
const useStyles=createThemedStyles(c=>StyleSheet.create({backdrop:{flex:1,justifyContent:"center",padding:24,backgroundColor:"rgba(0,0,0,0.55)"},sheet:{maxHeight:"85%",padding:20,borderRadius:22,backgroundColor:c.card,gap:12},title:{fontSize:20,fontWeight:"800",color:c.navy},row:{minHeight:48,justifyContent:"center",borderBottomWidth:1,borderColor:c.border},text:{fontSize:16,color:c.navy,fontWeight:"600"}}));
