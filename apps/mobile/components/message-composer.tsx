import {useEffect,useRef,useState,type ComponentRef} from "react";
import {Alert,Image,Keyboard,Pressable,ScrollView,StyleSheet,Text,TextInput,View} from "react-native";
import * as SecureStore from "expo-secure-store";
import {useNavigation} from "./navigation-provider";
import * as Crypto from "expo-crypto";
import * as ImagePicker from "expo-image-picker";
import {supabase} from "../lib/supabase";
import {prepareMessagePhoto} from "../lib/customer-messaging";
import {createThemedStyles} from "./theme-provider";
import {focusMessageInput} from "../lib/messageKeyboard";
import type {SendConversationMessageRequest} from "@servonas/shared";

type Photo={id:string;uri:string};
export function MessageComposer({businessId,jobId,scope,initialText="",onSend,onSent}:{businessId:string;jobId?:string;scope:string;initialText?:string;
 onSend:(input:SendConversationMessageRequest)=>Promise<unknown>;onSent:()=>void}){
 const s=useStyles(),[body,setBody]=useState(initialText),[photos,setPhotos]=useState<Photo[]>([]),
 [busy,setBusy]=useState(false),[error,setError]=useState(""),[uncertain,setUncertain]=useState(false);
 const requestId=useRef<string|undefined>(undefined);
 const inputRef=useRef<ComponentRef<typeof TextInput>>(null);
 const {state}=useNavigation(),storageKey=`servonas.message.pending.${state.userId??"unknown"}.${businessId}.${scope}`;
 const [ready,setReady]=useState(false);
 useEffect(()=>{let live=true;setReady(false);
  void SecureStore.getItemAsync(storageKey).then(value=>{if(live){if(value){requestId.current=value;setUncertain(true);setError("A previous submission needs verification. Check delivery before composing again.");}setReady(true);}})
   .catch(()=>{if(live){setUncertain(true);setError("Secure draft recovery is unavailable.");setReady(true);}});
  return()=>{live=false;};
 },[storageKey]);
 async function pick(source:"library"|"camera"){
  if(busy||uncertain||photos.length>=10)return;
  setBusy(true);setError("");
  try{
   const permission=source==="camera"?await ImagePicker.requestCameraPermissionsAsync():await ImagePicker.requestMediaLibraryPermissionsAsync();
   if(!permission.granted)throw Error("Photo-library permission is required.");
   const options={mediaTypes:["images"] as ImagePicker.MediaType[],quality:0.8};
   const result=source==="camera"?await ImagePicker.launchCameraAsync(options):await ImagePicker.launchImageLibraryAsync(options);
   if(result.canceled)return;
   const asset=result.assets[0],size=asset.fileSize;
   if(!size||size<=0||size>5*1024*1024)throw Error("Choose a photo under 5 MB.");
   const type=asset.mimeType==="image/png"?"image/png":asset.mimeType==="image/gif"?"image/gif":"image/jpeg";
   const target=await prepareMessagePhoto(businessId,{name:asset.fileName??"photo.jpg",contentType:type,fileSizeBytes:size,ordinal:photos.length},jobId);
   const bytes=await fetch(asset.uri).then(r=>{if(!r.ok)throw Error("Could not read photo.");return r.blob();});
   const {error}=await supabase.storage.from(target.bucket).uploadToSignedUrl(target.path,target.uploadToken,bytes,{contentType:type});
   if(error)throw Error("Photo upload failed. Select the photo again.");
   setPhotos(p=>[...p,{id:target.attachmentId,uri:asset.uri}]);requestId.current=undefined;
  }catch(e){setError(e instanceof Error?e.message:"Photo upload failed.");}finally{setBusy(false);}
 }
 async function send(){
  if(!ready||busy||uncertain||(!body.trim()&&!photos.length))return;
  setBusy(true);setError("");requestId.current??=Crypto.randomUUID();
  try{await SecureStore.setItemAsync(storageKey,requestId.current);await onSend({body:body.trim(),attachmentIds:photos.map(p=>p.id),idempotencyKey:requestId.current});
   await SecureStore.deleteItemAsync(storageKey);setBody("");setPhotos([]);requestId.current=undefined;Keyboard.dismiss();onSent();
  }catch(e){
   // A failed HTTP response can follow provider acceptance. Keep the draft locked.
   setUncertain(true);setError((e instanceof Error?e.message:"Submission could not be confirmed.")+" Refresh the conversation and verify delivery before composing another message.");
  }finally{setBusy(false);}
 }
 function discard(){Alert.alert("Discard this draft?","Verify the previous submission before sending another message.",[
  {text:"Cancel",style:"cancel"},{text:"Discard",style:"destructive",onPress:()=>{void SecureStore.deleteItemAsync(storageKey).then(()=>{setBody("");setPhotos([]);setError("");setUncertain(false);requestId.current=undefined;}).catch(()=>setError("Unable to clear the pending submission."));}}
 ]);}
 return <View style={s.box}>
  {photos.length>0?<ScrollView horizontal contentContainerStyle={s.photos}>{photos.map(p=><Pressable key={p.id} accessibilityLabel="Remove photo" disabled={busy||uncertain} onPress={()=>{setPhotos(v=>v.filter(x=>x.id!==p.id));requestId.current=undefined;}}><Image alt="Selected photo" accessibilityLabel="Selected photo" source={{uri:p.uri}} style={s.thumb}/><Text style={s.link}>Remove</Text></Pressable>)}</ScrollView>:null}
  <TextInput ref={inputRef} accessibilityLabel="Message text" multiline submitBehavior="newline" showSoftInputOnFocus
   onTouchStart={()=>focusMessageInput(inputRef.current,!busy&&!uncertain)}
   maxLength={1600} value={body} editable={!busy&&!uncertain} placeholder="Type a message" placeholderTextColor={s.placeholder.color} style={s.input} onChangeText={v=>{setBody(v);requestId.current=undefined;}}/>
  <View style={s.actions}><Pressable style={s.action} disabled={busy||uncertain||photos.length>=10} onPress={()=>Alert.alert("Add a photo","Choose a source.",[{text:"Cancel",style:"cancel"},{text:"Photo library",onPress:()=>void pick("library")},{text:"Camera",onPress:()=>void pick("camera")}])}><Text style={s.link}>＋ Photo</Text></Pressable>
   <Pressable accessibilityRole="button" disabled={!ready||busy||uncertain||(!body.trim()&&!photos.length)} onPress={()=>void send()} style={[s.send,(busy||uncertain)&&s.disabled]}><Text style={s.sendText}>{busy?"Working…":"Send"}</Text></Pressable></View>
  {error?<Text accessibilityRole="alert" style={s.error}>{error}</Text>:null}
  {uncertain?<Pressable style={s.action} onPress={discard}><Text style={s.link}>Discard draft after verification</Text></Pressable>:null}
 </View>;
}
const useStyles=createThemedStyles(c=>StyleSheet.create({
 box:{flexShrink:0,backgroundColor:c.card,borderTopWidth:1,borderColor:c.border,padding:12,gap:8},
 input:{color:c.navy,minHeight:52,maxHeight:130,borderWidth:1,borderColor:c.border,borderRadius:13,padding:10,textAlignVertical:"top"},
 placeholder:{color:c.muted},actions:{flexDirection:"row",alignItems:"center",justifyContent:"space-between"},
 action:{minHeight:48,justifyContent:"center",paddingHorizontal:8},link:{color:c.blue,fontWeight:"700"},
 send:{minHeight:48,justifyContent:"center",paddingHorizontal:20,backgroundColor:c.primarySurface,borderRadius:12},sendText:{color:c.onPrimarySurface,fontWeight:"800"},
 disabled:{opacity:.6},error:{color:c.danger},photos:{gap:10},thumb:{width:58,height:58,borderRadius:8}
}));
