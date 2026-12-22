import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {transformSync} from "esbuild";
import {focusMessageInput} from "../apps/mobile/lib/messageKeyboard";

type Element={type:string;props:Record<string,any>};

// Exercise the real composer handlers with native views and storage replaced
// by test doubles. This does not simulate an iOS keyboard or layout.
function composerHarness(){
 const states:any[]=[],refs:{current:any}[]=[];
 let stateIndex=0,refIndex=0,dismissals=0;
 const stored=new Map<string,string>();
 const element=(type:string,props:Record<string,any>):Element=>({type,props});
 const native={Alert:{alert:()=>{}},Keyboard:{dismiss:()=>{dismissals++;}},
  Image:"Image",Pressable:"Pressable",ScrollView:"ScrollView",Text:"Text",
  TextInput:"TextInput",View:"View",StyleSheet:{create:(x:unknown)=>x}};
 const modules:Record<string,any>={
  react:{useState:(initial:any)=>{const i=stateIndex++;if(!(i in states))states[i]=initial;
   return [states[i],(next:any)=>{states[i]=typeof next==="function"?next(states[i]):next;}];},
   useRef:(initial:any)=>{const i=refIndex++;return refs[i]??=( {current:initial} );},useEffect:()=>{}},
  "react/jsx-runtime":{jsx:element,jsxs:element,Fragment:"Fragment"},
  "react-native":native,
  "expo-secure-store":{setItemAsync:async(k:string,v:string)=>{stored.set(k,v);},
   deleteItemAsync:async(k:string)=>{stored.delete(k);}},
  "expo-crypto":{randomUUID:()=>"test-request"},
  "expo-image-picker":{},
  "./navigation-provider":{useNavigation:()=>({state:{userId:"user"}})},
  "../lib/supabase":{},"../lib/customer-messaging":{},
  "./theme-provider":{createThemedStyles:()=>()=>({placeholder:{color:"#999"}})},
  "../lib/messageKeyboard":{focusMessageInput},
 };
 const source=readFileSync("apps/mobile/components/message-composer.tsx","utf8");
 const code=transformSync(source,{loader:"tsx",format:"cjs",jsx:"automatic"}).code;
 const exports:Record<string,any>={},cjsModule={exports};
 runInNewContext(code,{exports,module:cjsModule,require:(name:string)=>{
  if(!(name in modules))throw Error("Unexpected module "+name);return modules[name];
 }});
 const sent:any[]=[];
 const props={businessId:"business",scope:"conversation",onSend:async(input:any)=>{sent.push(input);},onSent:()=>{}};
 function render(){stateIndex=0;refIndex=0;return cjsModule.exports.MessageComposer(props) as Element;}
 function find(root:Element,type:string):Element{
  if(root?.type===type)return root;
  const children=root?.props?.children;
  for(const child of Array.isArray(children)?children:[children]){
   if(child&&typeof child==="object"&&"type" in child){try{return find(child,type);}catch{}}
  }
  throw Error("Missing "+type);
 }
 return {render,find,states,sent,stored,dismissals:()=>dismissals};
}

test("composer touch focuses the native field and Return never submits",()=>{
 const h=composerHarness(),input=h.find(h.render(),"TextInput");
 let focused=false,focusCalls=0;
 input.props.ref.current={isFocused:()=>focused,focus:()=>{focused=true;focusCalls++;}};
 input.props.onTouchStart();
 input.props.onTouchStart();
 assert.equal(focusCalls,1);
 assert.equal(input.props.submitBehavior,"newline");
 assert.equal(input.props.showSoftInputOnFocus,true);
 assert.equal(input.props.onSubmitEditing,undefined);
 assert.equal(h.sent.length,0);
 input.props.onChangeText("first\nsecond");
 assert.equal(h.find(h.render(),"TextInput").props.value,"first\nsecond");
});

test("pending or uncertain sends cannot refocus the locked input",()=>{
 const h=composerHarness();
 h.states[4]=true;
 const input=h.find(h.render(),"TextInput");
 let focusCalls=0;
 input.props.ref.current={isFocused:()=>false,focus:()=>{focusCalls++;}};
 assert.equal(input.props.editable,false);
 input.props.onTouchStart();
 assert.equal(focusCalls,0);
 assert.equal(h.sent.length,0);
});
