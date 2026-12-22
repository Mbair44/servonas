import {useCallback,useState} from "react";
import {Keyboard,KeyboardAvoidingView,Platform,Pressable,StyleSheet,Text,TouchableWithoutFeedback,View} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {useFocusEffect,useLocalSearchParams,useRouter} from "expo-router";
import {useNavigation} from "../../../../components/navigation-provider";
import {MessageComposer} from "../../../../components/message-composer";
import {createThemedStyles} from "../../../../components/theme-provider";
import {sendJobCustomerMessage} from "../../../../lib/customer-messaging";
export default function JobMessage(){
 const {businessId,jobId,name}=useLocalSearchParams<{businessId:string;jobId:string;name?:string}>();
 const {state,workspace}=useNavigation(),router=useRouter(),s=useStyles(),[sent,setSent]=useState(false);
 useFocusEffect(useCallback(()=>()=>Keyboard.dismiss(),[]));
 const allowed=state.phase==="ready"&&workspace?.id===businessId&&workspace.technicianEligible;
 return <SafeAreaView style={s.safe}><KeyboardAvoidingView style={s.flex} behavior={Platform.OS==="ios"?"padding":"height"}>
  <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}><View style={s.content}><Pressable style={s.touch} onPress={()=>{Keyboard.dismiss();router.back();}}><Text style={s.link}>‹ Job</Text></Pressable>
   <Text accessibilityRole="header" style={s.title}>Message customer</Text>
   <Text style={s.muted}>{name??"Assigned job customer"}</Text>
   <Text style={s.muted}>{allowed?"Messages are sent to the assigned job’s customer.":"Assigned job access is required."}</Text>
   {sent?<Text style={s.link}>Message submitted.</Text>:null}
  </View></TouchableWithoutFeedback>
  {allowed?<MessageComposer businessId={businessId} jobId={jobId} scope={"job."+jobId} onSend={input=>sendJobCustomerMessage(businessId,jobId,input)} onSent={()=>setSent(true)}/>:null}
 </KeyboardAvoidingView></SafeAreaView>;
}
const useStyles=createThemedStyles(c=>StyleSheet.create({
 safe:{flex:1,backgroundColor:c.background},flex:{flex:1},content:{flex:1,padding:20,gap:12},
 touch:{minHeight:48,justifyContent:"center"},link:{color:c.blue,fontWeight:"800"},
 title:{fontSize:30,fontWeight:"800",color:c.navy},muted:{color:c.muted}
}));
