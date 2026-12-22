import {useEffect,useRef,useState} from "react";
import {Alert,Image,Keyboard,Pressable,ScrollView,StyleSheet,Text,TextInput,View} from "react-native";
import * as SecureStore from "expo-secure-store";
import {useNavigation} from "./navigation-provider";
import * as Crypto from "expo-crypto";
import * as ImagePicker from "expo-image-picker";
import {supabase} from "../lib/supabase";
import {decodeMessagePhoto,nextPhotoOrdinal,messagePhotoFits,messageBytesFit} from "../lib/messagePhotoUpload";
import {prepareMessagePhoto} from "../lib/customer-messaging";
import {createThemedStyles} from "./theme-provider";
import {confirmedSubmission,messagePendingKey,recoverMessageDraft,type DraftRecovery} from "../lib/messageDraftRecovery";
import type {SendConversationMessageRequest} from "@servonas/shared";

type Photo={id:string;uri:string;size:number;ordinal:number};
type PendingPhoto=Omit<Photo,"id">&{bytes:ArrayBuffer};
export function MessageComposer({businessId,jobId,scope,initialText="",onSend,onSent}:{businessId:string;jobId?:string;scope:string;initialText?:string;
 onSend:(input:SendConversationMessageRequest)=>Promise<unknown>;onSent:()=>void}){
 const s=useStyles(),[body,setBody]=useState(initialText),[photos,setPhotos]=useState<Photo[]>([]),
 [pendingPhoto,setPendingPhoto]=useState<PendingPhoto|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[recovery,setRecovery]=useState<DraftRecovery>({kind:"loading"});
 const requestId=useRef<string|undefined>(undefined);
 const verifiedKey=useRef<string|null>(null),sending=useRef(false);
 const {state}=useNavigation(),storageKey=messagePendingKey(state.userId,businessId,scope);
 const [attempt,setAttempt]=useState(0);
 useEffect(()=>{let live=true;setRecovery({kind:"loading"});requestId.current=undefined;verifiedKey.current=null;
  void recoverMessageDraft(SecureStore,storageKey).then(result=>{
   if(!live)return;
   if(result.kind==="empty")verifiedKey.current=storageKey;
   if(result.kind==="pending")requestId.current=result.requestId;
   setRecovery(result);
  });
  return()=>{live=false;};
 },[storageKey,attempt]);
 const locked=recovery.kind==="pending"||recovery.kind==="corrupt";
 const readyToCompose=!!storageKey&&verifiedKey.current===storageKey&&recovery.kind==="empty"&&!busy;
 const canSend=readyToCompose&&!pendingPhoto;
 const editable=!busy&&!locked;
 async function uploadPhoto(photo:PendingPhoto){
  let target:Awaited<ReturnType<typeof prepareMessagePhoto>>;
  try{target=await prepareMessagePhoto(businessId,{name:"photo.jpg",contentType:"image/jpeg",fileSizeBytes:photo.size,ordinal:photo.ordinal},jobId);}
  catch{throw Error("Could not authorize the photo upload. Check your connection and workspace access, then retry.");}
  // ArrayBuffer makes storage-js use the raw content-type header instead of a multipart Blob.
  const {error}=await supabase.storage.from(target.bucket).uploadToSignedUrl(target.path,target.uploadToken,photo.bytes,{contentType:"image/jpeg"});
  if(error)throw Error("Photo upload failed. Check your connection and retry. Other attachments are preserved.");
  setPhotos(p=>[...p,{id:target.attachmentId,uri:photo.uri,size:photo.size,ordinal:photo.ordinal}]);
  setPendingPhoto(null);requestId.current=undefined;
 }
 async function retryPhoto(){
  if(!readyToCompose||!pendingPhoto)return;
  setBusy(true);setError("");
  try{await uploadPhoto(pendingPhoto);}catch(e){setError(e instanceof Error?e.message:"Photo upload failed. Retry or remove the photo.");}
  finally{setBusy(false);}
 }
 async function pick(source:"library"|"camera"){
  if(!canSend||photos.length>=10)return;
  setBusy(true);setError("");
  try{
   const permission=source==="camera"?await ImagePicker.requestCameraPermissionsAsync():await ImagePicker.requestMediaLibraryPermissionsAsync();
   if(!permission.granted)throw Error("Photo-library permission is required.");
   const options:ImagePicker.ImagePickerOptions={mediaTypes:["images"],quality:0.7,base64:true,
    preferredAssetRepresentationMode:ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible};
   const result=source==="camera"?await ImagePicker.launchCameraAsync(options):await ImagePicker.launchImageLibraryAsync(options);
   if(result.canceled)return;
   const asset=result.assets[0];
   const bytes=decodeMessagePhoto(asset.base64),size=bytes.byteLength;
   if(!messagePhotoFits(photos.map(p=>p.size),size))throw Error("Photos together must be 5 MB or smaller. Remove a photo or choose a smaller one.");
   const ordinal=nextPhotoOrdinal(photos.map(p=>p.ordinal));
   const photo={bytes,uri:asset.uri,size,ordinal};
   setPendingPhoto(photo);
   await uploadPhoto(photo);
  }catch(e){setError(e instanceof Error?e.message:"Photo upload failed.");}finally{setBusy(false);}
 }
 async function send(){
  if(!canSend||sending.current||!storageKey||(!body.trim()&&!photos.length))return;
  if(!messageBytesFit(photos.map(p=>p.size),body.trim())){setError("Message text and photos together must be 5 MB or smaller. Remove a photo or shorten the message.");return;}
  sending.current=true;setBusy(true);setError("");requestId.current??=Crypto.randomUUID();
  const id=requestId.current;
  try{
   try{await SecureStore.setItemAsync(storageKey,id);}
   catch{
    // No request was made. Re-read before allowing another send in case the write landed.
    requestId.current=undefined;verifiedKey.current=null;setRecovery({kind:"unavailable"});
    setError("No message was sent. Secure storage could not be saved. Retry recovery.");
    return;
   }
   try{
    const result=await onSend({body:body.trim(),attachmentIds:photos.map(p=>p.id),idempotencyKey:id});
    if(!confirmedSubmission(result))throw Error("Submission could not be confirmed.");
   }catch(e){
    verifiedKey.current=null;setRecovery({kind:"pending",requestId:id});
    setError((e instanceof Error?e.message:"Submission could not be confirmed.")+" Verify delivery before clearing this pending submission.");
    return;
   }
   verifiedKey.current=null;setRecovery({kind:"pending",requestId:id});
   setBody("");setPhotos([]);setPendingPhoto(null);Keyboard.dismiss();
   try{await SecureStore.deleteItemAsync(storageKey);requestId.current=undefined;verifiedKey.current=storageKey;setRecovery({kind:"empty"});}
   catch{
    verifiedKey.current=null;setRecovery({kind:"pending",requestId:id});
    setError("Submission was confirmed, but its secure record could not be cleared. Verify delivery before clearing it.");
   }
   onSent();
  }finally{sending.current=false;setBusy(false);}
 }
 function discard(){
  if(!storageKey||!locked||busy)return;
  Alert.alert("Clear pending submission?","First verify the message in the conversation or with your office. Clearing this record allows a new send.",[
   {text:"Cancel",style:"cancel"},{text:"Verified, clear record",style:"destructive",onPress:()=>{
    setBusy(true);
    void SecureStore.deleteItemAsync(storageKey).then(()=>{
     setBody("");setPhotos([]);setPendingPhoto(null);setError("");setRecovery({kind:"empty"});verifiedKey.current=storageKey;requestId.current=undefined;
    }).catch(()=>setError("Unable to clear the secure record. Retry after unlocking the device.")).finally(()=>setBusy(false));
   }}
  ]);
 }
 function retryRecovery(){if(!busy){setError("");setRecovery({kind:"loading"});setAttempt(n=>n+1);}}
 return <View style={s.box}>
  {photos.length>0?<ScrollView horizontal contentContainerStyle={s.photos}>{photos.map(p=><Pressable key={p.id} accessibilityLabel="Remove photo" disabled={!readyToCompose} onPress={()=>{setPhotos(v=>v.filter(x=>x.id!==p.id));requestId.current=undefined;}}><Image alt="Selected photo" accessibilityLabel="Selected photo" source={{uri:p.uri}} style={s.thumb}/><Text style={s.link}>Remove</Text></Pressable>)}</ScrollView>:null}
  <TextInput accessibilityLabel="Message text" multiline submitBehavior="newline" showSoftInputOnFocus
   maxLength={1600} value={body} editable={editable} placeholder="Type a message" placeholderTextColor={s.placeholder.color} style={s.input} onChangeText={setBody}/>
  {pendingPhoto?<View>
   <Image alt="Photo awaiting upload" source={{uri:pendingPhoto.uri}} style={s.thumb}/>
   <Pressable style={s.action} disabled={!readyToCompose} onPress={()=>void retryPhoto()}><Text style={s.link}>Retry photo upload</Text></Pressable>
   <Pressable style={s.action} disabled={busy} onPress={()=>{setPendingPhoto(null);setError("");}}><Text style={s.link}>Remove pending photo</Text></Pressable>
  </View>:null}
  <View style={s.actions}><Pressable style={s.action} disabled={!canSend||photos.length>=10} onPress={()=>Alert.alert("Add a photo","Choose a source.",[{text:"Cancel",style:"cancel"},{text:"Photo library",onPress:()=>void pick("library")},{text:"Camera",onPress:()=>void pick("camera")}])}><Text style={s.link}>＋ Photo</Text></Pressable>
   <Pressable accessibilityRole="button" disabled={!canSend||(!body.trim()&&!photos.length)} onPress={()=>void send()} style={[s.send,!canSend&&s.disabled]}><Text style={s.sendText}>{busy?"Working…":"Send"}</Text></Pressable></View>
  {error?<Text accessibilityRole="alert" style={s.error}>{error}</Text>:null}
  {recovery.kind==="unavailable"?<>
   <Text accessibilityRole="alert" style={s.error}>Secure storage is unavailable. Unlock the device and retry recovery. If it persists, contact support before sending.</Text>
   <Pressable style={s.action} onPress={retryRecovery}><Text style={s.link}>Retry secure recovery</Text></Pressable>
  </>:null}
  {locked?<>
   <Text accessibilityRole="alert" style={s.error}>{recovery.kind==="corrupt"?"The secure submission record is invalid.":"A previous submission needs verification."} Check delivery with your office before clearing the record.</Text>
   <Pressable style={s.action} onPress={discard}><Text style={s.link}>Clear record after verification</Text></Pressable>
  </>:null}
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
