import React,{useLayoutEffect,useRef} from "react";
type Props=any;
function css(style:any):React.CSSProperties{
  const source=Array.isArray(style)?Object.assign({},...style.filter(Boolean)):style??{};
  const out:any={...source};
  if(out.paddingHorizontal!==undefined){out.paddingLeft=out.paddingRight=out.paddingHorizontal;delete out.paddingHorizontal;}
  if(out.paddingVertical!==undefined){out.paddingTop=out.paddingBottom=out.paddingVertical;delete out.paddingVertical;}
  if(out.marginHorizontal!==undefined){out.marginLeft=out.marginRight=out.marginHorizontal;delete out.marginHorizontal;}
  if(out.borderWidth!==undefined){out.borderStyle="solid";}
  if(out.flex!==undefined&&typeof out.flex==="number")out.flex=out.flex===0?"0 0 auto":String(out.flex)+" 1 0%";
  if(out.transform)out.transform=out.transform.map((t:any)=>Object.entries(t).map(([k,v])=>k+"("+v+")").join(" ")).join(" ");
  const scale=Number(new URLSearchParams(location.search).get("scale")??1);
  if(typeof out.fontSize==="number")out.fontSize*=scale;
  for(const k of ["elevation","lineHeight"])if(k==="lineHeight"&&typeof out[k]==="number")out[k]=out[k]+"px";
  return out;
}
export const StyleSheet={create:(v:any)=>v,flatten:css};
export function useWindowDimensions(){return {width:window.innerWidth,height:window.innerHeight,fontScale:Number(new URLSearchParams(location.search).get("scale")??1),scale:1};}
export function View({children,style,...p}:Props){return <div style={{display:"flex",position:"relative",flexDirection:"column",minWidth:0,minHeight:0,...css(style)}} {...(p.accessibilityRole?{role:p.accessibilityRole}:{})}>{children}</div>;}
export function Text({children,style,...p}:Props){
  const textStyle:any=css(style);
  if(p.adjustsFontSizeToFit&&typeof textStyle.fontSize==="number")textStyle.fontSize*=Number(p.minimumFontScale??.8);
  return <span style={{whiteSpace:p.numberOfLines?"normal":"pre-wrap",...(p.numberOfLines?{overflow:"hidden",maxWidth:"100%"}:{}),...textStyle}} role={p.accessibilityRole}>{children}</span>;
}
export function Pressable({children,style,onPress,disabled,...p}:Props){
  return <button disabled={disabled} aria-label={p.accessibilityLabel} onClick={onPress} style={{display:"flex",flexDirection:"column",alignItems:"stretch",textAlign:"left",font:"inherit",color:"inherit",background:"transparent",border:0,padding:0,...css(typeof style==="function"?style({pressed:false}):style)}}>{children}</button>;
}
export function TextInput({value,onChangeText,placeholder,style,...p}:Props){return <input aria-label={p.accessibilityLabel} value={value} placeholder={placeholder} onChange={e=>onChangeText(e.target.value)} style={{background:"transparent",...css(style)}}/>;}
export function SafeAreaView(p:Props){return <View {...p}/>;}
export function ScrollView({children,contentContainerStyle}:Props){return <div style={{overflowY:"auto",minHeight:0,flex:"1 1 auto"}}><View style={contentContainerStyle}>{children}</View></div>;}
export function Modal({visible,children}:Props){return visible?<div style={{position:"fixed",inset:0,display:"flex",zIndex:10}}>{children}</div>:null;}
export function ActivityIndicator(){return <span>Loading…</span>;}
export function RefreshControl(){return null;}
export const Keyboard={dismiss:()=>undefined};
export function FlatList({data,renderItem,ListHeaderComponent,ListEmptyComponent,ListFooterComponent,contentContainerStyle,onContentSizeChange,inverted}:Props){
  const content=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{if(content.current)onContentSizeChange?.();},[data.length]);
  return <div style={{overflowY:"auto",flex:1,minHeight:0}}><div ref={content} style={{display:"flex",flexDirection:"column",...css(contentContainerStyle)}}>
    {ListHeaderComponent}{data.length?(inverted?[...data].reverse():data).map((item:any,index:number)=><React.Fragment key={item.key}>{renderItem({item,index})}</React.Fragment>):ListEmptyComponent}{ListFooterComponent}
  </div></div>;
}
export const KeyboardAvoidingView=View;
export const Platform={OS:"ios"};
export function Image({source,style}:Props){return <img src={source?.uri} style={{objectFit:"cover",...css(style)}}/>;}
export const Alert={alert:(title:string,message:string,buttons:Props[])=>{if(window.confirm(title+" "+message))buttons?.at(-1)?.onPress?.();}};
export const TouchableWithoutFeedback=View;
