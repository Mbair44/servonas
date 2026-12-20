// Browser-only adapter for reviewing the shared native components.
import React,{useSyncExternalStore} from "react";
const flatten=(value:any):any=>Array.isArray(value)?Object.assign({},...value.map(flatten)):value||{};
function css(value:any){const s=flatten(value),out:any={display:"flex",flexDirection:"column",boxSizing:"border-box",minWidth:0};
 for(const [k,v] of Object.entries(s)){
  if(k==="transform"&&Array.isArray(v))out.transform=v.map((t:any)=>Object.entries(t).map(([name,val])=>`${name}(${val})`).join(" ")).join(" ");
  else if(k==="paddingHorizontal"){out.paddingLeft=v;out.paddingRight=v;}
  else if(k==="paddingVertical"){out.paddingTop=v;out.paddingBottom=v;}
  else if(k==="marginHorizontal"){out.marginLeft=v;out.marginRight=v;}
  else if(k==="borderWidth"){out.borderStyle="solid";out.borderWidth=v;}
  else if(k==="borderBottomWidth"||k==="borderTopWidth"){out[k]=v;out[k==="borderBottomWidth"?"borderBottomStyle":"borderTopStyle"]="solid";}
  else if(k==="textAlign")out.textAlign=v;
  else if(k==="fontSize"&&typeof v==="number")out.fontSize=v*(location.search.includes("large=1")?1.25:1);
  else if(k==="lineHeight")out.lineHeight=Number(v)*(location.search.includes("large=1")?1.25:1)+"px";
  else if(!["elevation","shadowColor","shadowOffset","shadowOpacity","shadowRadius"].includes(k))out[k]=v;
 }
 return out;
}
function component(tag:string){return function Native({children,style,onPress,accessibilityLabel,accessibilityRole,disabled,...rest}:any){
 const value=typeof style==="function"?style({pressed:false}):style;
 const resolved=css(value);
 if(tag==="span"||tag==="button")resolved.textAlign=resolved.textAlign??"left";
 if(rest.adjustsFontSizeToFit&&location.search.includes("large=1")&&typeof resolved.fontSize==="number")resolved.fontSize*=0.8;
 return React.createElement(tag,{style:resolved,onClick:onPress,disabled,"aria-label":accessibilityLabel,role:accessibilityRole==="header"?"heading":accessibilityRole},children);
};}
export const View=component("div"),Text=component("span"),Pressable=component("button"),TextInput=component("input"),Modal=component("div");
export const ActivityIndicator=component("div"),RefreshControl=component("div");
export const Keyboard={dismiss:()=>{}},Platform={OS:"ios"},StyleSheet={create:(v:any)=>v};
export function useColorScheme(){return useSyncExternalStore(cb=>{const q=matchMedia("(prefers-color-scheme: dark)");q.addEventListener("change",cb);return()=>q.removeEventListener("change",cb);},()=>matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");}

export function ScrollView({children,style,contentContainerStyle}:any){return <div style={{...css(style),overflowY:"auto"}}><div style={css(contentContainerStyle)}>{children}</div></div>;}

export function TouchableWithoutFeedback({children}:any){return <>{children}</>;}
export function Switch({value,onValueChange,accessibilityLabel}:any){return <button aria-label={accessibilityLabel} onClick={()=>onValueChange(!value)} style={{borderRadius:20,width:48,height:28,background:value?"#205BC4":"#65748a",padding:3}}><span style={{width:22,height:22,borderRadius:20,background:"white",marginLeft:value?20:0}}/></button>;}
export const Linking={openURL:async()=>{}},Alert={alert:()=>{}};
