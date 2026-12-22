import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {transformSync} from "esbuild";
import * as photoUpload from "../apps/mobile/lib/messagePhotoUpload";
import {messagePendingKey,recoverMessageDraft,confirmedSubmission} from "../apps/mobile/lib/messageDraftRecovery";

const id="12345678-1234-4234-8234-123456789abc";
const user="22345678-1234-4234-8234-123456789abc";
const business="32345678-1234-4234-8234-123456789abc";
const customer="customer:"+id;
const job="job."+id;

// Run Expo's installed JavaScript validator with only the native bridge replaced.
function secureStore(){
 const values=new Map<string,string>();
 let reads=0,readFailure=false,writeFailure=false,deleteFailure=false;
 const bridge={
  async getValueWithKeyAsync(key:string){reads++;if(readFailure)throw Error("keychain unavailable");return values.get(key)??null;},
  async setValueWithKeyAsync(value:string,key:string){if(writeFailure)throw Error("write failed");values.set(key,value);},
  async deleteValueWithKeyAsync(key:string){if(deleteFailure)throw Error("delete failed");values.delete(key);}
 };
 const source=readFileSync("apps/mobile/node_modules/expo-secure-store/build/SecureStore.js","utf8");
 const code=transformSync(source,{format:"cjs"}).code;
 const exports:Record<string,any>={},cjsModule={exports};
 runInNewContext(code,{exports,module:cjsModule,require:(name:string)=>{
  assert.equal(name,"./ExpoSecureStore");return {__esModule:true,default:bridge};
 }});
 return {api:cjsModule.exports as any,values,reads:()=>reads,
  failRead:(v:boolean)=>{readFailure=v;},failWrite:(v:boolean)=>{writeFailure=v;},failDelete:(v:boolean)=>{deleteFailure=v;}};
}

test("Expo rejects the original office key before the native bridge, including fresh conversations",async()=>{
 const store=secureStore();
 for(const scope of [customer,"phone:+16025550123"]){
  await assert.rejects(store.api.getItemAsync(`servonas.message.pending.user.business.${scope}`),/Invalid key/);
  const key=messagePendingKey("user","business",scope)!;
  assert.match(key,/^[\w.-]+$/);
  assert.equal((await recoverMessageDraft(store.api,key)).kind,"empty");
 }
 assert.equal(store.reads(),2);
 assert.notEqual(messagePendingKey("user","business",customer),messagePendingKey("other","business",customer));
 assert.notEqual(messagePendingKey("user","business",customer),messagePendingKey("user","other",customer));
 assert.notEqual(messagePendingKey("a.b","c","job"),messagePendingKey("a","b.c","job"));
 assert.notEqual(messagePendingKey(user,business,customer),messagePendingKey(user,business,"customer:"+user));
});

test("missing, legacy pending, corrupt and native failures remain distinct",async()=>{
 const store=secureStore(),key=messagePendingKey(user,business,job)!;
 assert.equal(key,`servonas.message.pending.${user}.${business}.${job}`);
 assert.equal((await recoverMessageDraft(store.api,key)).kind,"empty");
 await store.api.setItemAsync(key,id);
 const pending=await recoverMessageDraft(store.api,key);
 assert.equal(pending.kind,"pending");
 if(pending.kind==="pending")assert.equal(pending.requestId,id);
 store.values.set(key,"");
 assert.equal((await recoverMessageDraft(store.api,key)).kind,"corrupt");
 store.failRead(true);
 assert.equal((await recoverMessageDraft(store.api,key)).kind,"unavailable");
 assert.equal((await recoverMessageDraft(store.api,null)).kind,"unavailable");
 assert.equal(store.values.get(key),"");
});

test("only explicit confirmed submissions count as confirmed",()=>{
 assert.equal(confirmedSubmission({submitted:true,uncertain:false}),true);
 for(const result of [undefined,{}, {submitted:true,uncertain:true},{submitted:false,uncertain:false}])
  assert.equal(confirmedSubmission(result),false);
});

type Element={type:string;props:Record<string,any>};
// Execute component effects and handlers with the actual Expo JS validator.
function harness(scope:string,jobId?:string,store=secureStore()){
 const states:any[]=[],refs:{current:any}[]=[],effects:any[]=[];
 let si=0,ri=0,ei=0,alert:any,sendResult:any={submitted:true,uncertain:false},sendError=false;
 const sent:any[]=[],uploads:any[]=[],prepared:any[]=[];
 let uploadFails=false,photoIndex=0;
 const jpeg=Buffer.from([255,216,255,224,0,2,255,217]).toString("base64");
 const element=(type:string,props:Record<string,any>):Element=>({type,props});
 const modules:Record<string,any>={
  react:{useState:(initial:any)=>{const i=si++;if(!(i in states))states[i]=initial;
   return [states[i],(next:any)=>{states[i]=typeof next==="function"?next(states[i]):next;}];},
   useRef:(initial:any)=>{const i=ri++;return refs[i]??={current:initial};},
   useEffect:(fn:()=>void,deps:unknown[])=>{const i=ei++,old=effects[i];
    if(!old||deps.some((d,j)=>d!==old.deps[j])){old?.cleanup?.();effects[i]={deps,cleanup:fn()};}}},
  "react/jsx-runtime":{jsx:element,jsxs:element,Fragment:"Fragment"},
  "react-native":{Alert:{alert:(...args:any[])=>{alert=args;}},Keyboard:{dismiss:()=>{}},
   Image:"Image",Pressable:"Pressable",ScrollView:"ScrollView",Text:"Text",TextInput:"TextInput",View:"View",StyleSheet:{create:(x:unknown)=>x}},
  "expo-secure-store":store.api,"expo-crypto":{randomUUID:()=>id},"expo-image-picker":{
   UIImagePickerPreferredAssetRepresentationMode:{Compatible:"compatible"},
   requestMediaLibraryPermissionsAsync:async()=>({granted:true}),requestCameraPermissionsAsync:async()=>({granted:true}),
   launchImageLibraryAsync:async()=>({canceled:false,assets:[{uri:"file:///photo"+(++photoIndex),base64:jpeg}]}),
   launchCameraAsync:async()=>({canceled:false,assets:[{uri:"file:///camera"+(++photoIndex),base64:jpeg}]})
  },
  "./navigation-provider":{useNavigation:()=>({state:{userId:"user"}})},
  "../lib/supabase":{supabase:{storage:{from:()=>({uploadToSignedUrl:async(...args:any[])=>{
   uploads.push(args);return {error:uploadFails?Error("storage"):null};
  }})}}},
  "../lib/customer-messaging":{prepareMessagePhoto:async(_business:string,input:any,jobId?:string)=>{
   prepared.push({input,jobId});return {bucket:"customer-message-media",path:"draft/"+prepared.length,
    uploadToken:"fake",attachmentId:"attachment-"+prepared.length};
  }},
  "../lib/messagePhotoUpload":photoUpload,
  "./theme-provider":{createThemedStyles:()=>()=>({placeholder:{color:"#999"}})},
  "../lib/messageDraftRecovery":{messagePendingKey,recoverMessageDraft,confirmedSubmission}
 };
 const source=readFileSync("apps/mobile/components/message-composer.tsx","utf8");
 const code=transformSync(source,{loader:"tsx",format:"cjs",jsx:"automatic"}).code;
 const exports:Record<string,any>={},cjsModule={exports};
 runInNewContext(code,{exports,module:cjsModule,require:(name:string)=>{if(!(name in modules))throw Error(name);return modules[name];}});
 const props={businessId:"business",scope,jobId,onSend:async(input:any)=>{
  sent.push(input);if(sendError)throw Error("network interrupted");return sendResult;
 },onSent:()=>{}};
 function render(){si=ri=ei=0;return cjsModule.exports.MessageComposer(props) as Element;}
 function all(root:Element):Element[]{
  const children=root.props.children;
  return [root,...(Array.isArray(children)?children:[children]).flatMap(c=>c&&typeof c==="object"&&"type" in c?all(c):[])];
 }
 function input(){return all(render()).find(e=>e.type==="TextInput")!;}
 function button(label:string){return all(render()).find(e=>e.type==="Pressable"&&e.props.children?.props?.children===label)!;}
 async function settle(){await new Promise<void>(resolve=>setImmediate(resolve));}
 return {store,render,input,button,settle,sent,uploads,prepared,elements:()=>all(render()),failUpload:(v:boolean)=>{uploadFails=v;},alert:()=>alert,
  result:(v:any)=>{sendResult=v;},error:()=>{sendError=true;}};
}

for(const [name,scope,jobId] of [["office",customer,undefined],["assigned job",job,id]] as const){
 test(name+" fresh composer accepts multiline typing and explicit send only",async()=>{
  const h=harness(scope,jobId);h.render();await h.settle();
  const input=h.input();assert.equal(input.props.editable,true);
  assert.equal(input.props.submitBehavior,"newline");assert.equal(input.props.onSubmitEditing,undefined);
  assert.equal(input.props.onTouchStart,undefined);
  input.props.onChangeText("first\nsecond");
  assert.equal(h.sent.length,0);
  h.button("Send").props.onPress();await h.settle();
  assert.equal(h.sent.length,1);assert.equal(h.sent[0].body,"first\nsecond");
  assert.equal(h.store.values.size,0);
 });
}

test("storage failure allows drafting but never sending until recovery succeeds",async()=>{
 const h=harness(customer);h.store.failRead(true);h.render();await h.settle();
 assert.equal(h.input().props.editable,true);
 h.input().props.onChangeText("draft");
 assert.equal(h.button("Send").props.disabled,true);
 h.button("Send").props.onPress();assert.equal(h.sent.length,0);
 h.store.failRead(false);h.button("Retry secure recovery").props.onPress();
 h.render();await h.settle();assert.equal(h.input().props.value,"draft");
 assert.equal(h.button("Send").props.disabled,false);
});

test("uncertain send retains record across remount and cannot be resent automatically",async()=>{
 const h=harness(customer);h.render();await h.settle();
 h.input().props.onChangeText("hello");h.error();h.button("Send").props.onPress();await h.settle();
 assert.equal(h.sent.length,1);assert.equal(h.store.values.size,1);
 assert.equal(h.input().props.editable,false);
 h.button("Send").props.onPress();await h.settle();assert.equal(h.sent.length,1);
 const reopened=harness(customer,undefined,h.store);reopened.render();await reopened.settle();
 assert.equal(reopened.input().props.editable,false);
 assert.equal(reopened.button("Send").props.disabled,true);
 reopened.button("Clear record after verification").props.onPress();
 assert.equal(reopened.store.values.size,1);
 reopened.alert()[2][1].onPress();await reopened.settle();
 assert.equal(reopened.store.values.size,0);assert.equal(reopened.input().props.editable,true);
 assert.equal(reopened.sent.length,0);
});

test("failed secure write does not submit; failed cleanup retains the pending record",async()=>{
 const h=harness(job,id);h.render();await h.settle();h.input().props.onChangeText("hello");
 h.store.failWrite(true);h.button("Send").props.onPress();await h.settle();
 assert.equal(h.sent.length,0);assert.equal(h.button("Send").props.disabled,true);
 const next=harness(job,id);next.render();await next.settle();next.input().props.onChangeText("hello");
 next.store.failDelete(true);next.button("Send").props.onPress();await next.settle();
 assert.equal(next.sent.length,1);assert.equal(next.store.values.size,1);
 assert.equal(next.input().props.editable,false);
});

test("ambiguous successful response retains the record",async()=>{
 const h=harness(customer);h.render();await h.settle();h.input().props.onChangeText("hello");
 h.result({submitted:true,uncertain:true});h.button("Send").props.onPress();await h.settle();
 assert.equal(h.store.values.size,1);assert.equal(h.input().props.editable,false);
});

for(const [name,scope,jobId] of [["office",customer,undefined],["assigned job",job,id]] as const){
 test(name+" uploads raw JPEG bytes, preserves partial failures and only sends explicitly",async()=>{
  const h=harness(scope,jobId);h.render();await h.settle();h.input().props.onChangeText("keep this");
  async function choose(){
   h.button("＋ Photo").props.onPress();
   h.alert()[2][1].onPress();await h.settle();
  }
  await choose();
  assert.equal(h.uploads.length,1);assert.ok(h.uploads[0][2] instanceof ArrayBuffer);
  assert.equal(h.uploads[0][3].contentType,"image/jpeg");assert.equal(h.prepared[0].jobId,jobId);
  assert.equal(h.sent.length,0);assert.equal(h.input().props.value,"keep this");
  h.failUpload(true);await choose();
  assert.equal(h.button("Send").props.disabled,true);
  assert.ok(h.button("Retry photo upload"));assert.equal(h.input().props.value,"keep this");
  h.failUpload(false);h.button("Retry photo upload").props.onPress();await h.settle();
  assert.equal(h.uploads.length,3);assert.equal(h.sent.length,0);
  h.button("Send").props.onPress();await h.settle();
  assert.deepEqual(Array.from(h.sent[0].attachmentIds),["attachment-1","attachment-3"]);
  assert.equal(h.sent[0].body,"keep this");
 });
}

test("removing a failed photo preserves uploaded previews and message text",async()=>{
 const h=harness(customer);h.render();await h.settle();h.input().props.onChangeText("keep draft");
 const choose=async()=>{h.button("＋ Photo").props.onPress();h.alert()[2][1].onPress();await h.settle();};
 await choose();h.failUpload(true);await choose();
 assert.equal(h.elements().filter(e=>e.type==="Image").length,2);
 h.button("Remove pending photo").props.onPress();
 assert.equal(h.elements().filter(e=>e.type==="Image").length,1);
 assert.equal(h.input().props.value,"keep draft");assert.equal(h.button("Send").props.disabled,false);
 const remove=h.elements().find(e=>e.type==="Pressable"&&e.props.accessibilityLabel==="Remove photo")!;
 remove.props.onPress();
 assert.equal(h.elements().filter(e=>e.type==="Image").length,0);
 assert.equal(h.sent.length,0);
});
