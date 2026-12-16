"use client";
import {useCallback,useEffect,useMemo,useRef,useState,type Dispatch,type SetStateAction} from "react";
import {bookingDraftMayWrite,chooseBookingDraft,emptyBookingDraft,parseBookingDraft,readBookingDraft,readBookingHandoff,
 type BookingDraft,type BookingDraftEnvelope,type BookingPeriod} from "@/lib/bookingDraft";
import {checkoutCartsOverlap} from "@/lib/checkoutAccessoryState";
import {readSetupSelection} from "@/lib/packageCheckoutDisplay";

type Seed={slug:string;offer?:string;initialCartState?:Record<string,number>;initialDateState?:Partial<BookingPeriod>;
 initialItemId?:string;initialPackageId?:string;inventoryIds:readonly string[];
 normalizePeriod:(period:BookingPeriod)=>BookingPeriod};
const storageKey=(slug:string,offer?:string)=>`servonas.booking-draft.v1.${slug}.${offer??"standard"}`;
function readJson(key:string):unknown{
 try{return JSON.parse(localStorage.getItem(key)??"null");}catch{return null;}
}
function legacySeed(input:Seed):BookingDraft{
 const {slug,offer}=input;
 const cartKey=`servonas.rental-booking-cart.${slug}`,dateKey=`servonas.rental-booking-date.${slug}`;
 const legacyCart=readJson(cartKey),legacyDate=readJson(dateKey);
 const legacyPackages=readJson(`servonas.rental-booking-packages.${slug}${offer==="christmas"?".christmas":""}`);
 const accessories=readJson(`servonas.rental-booking-catalog-addons.${slug}`);
 const savedAccessories=accessories&&typeof accessories==="object"&&"version" in accessories?accessories:null;
 const draft=parseBookingDraft({
  ...(offer==="christmas"&&input.initialDateState?.date?input.initialDateState:
   legacyDate&&typeof legacyDate==="object"?legacyDate:input.initialDateState??{}),
  rentals:legacyCart??input.initialCartState??{},packages:legacyPackages??{},
  ...(savedAccessories?{addons:"addons" in savedAccessories?savedAccessories.addons:{},
   banners:"banners" in savedAccessories?savedAccessories.banners:{},
   staleAddons:"staleAddons" in savedAccessories?savedAccessories.staleAddons:[],
   staleBanners:"staleBanners" in savedAccessories?savedAccessories.staleBanners:[],
   names:"names" in savedAccessories?savedAccessories.names:{}}:{})
 });
 const allowed=new Set(input.inventoryIds);
 draft.rentals=Object.fromEntries(Object.entries(draft.rentals).filter(([id])=>allowed.has(id)));
 const equipmentKey=JSON.stringify([Object.entries(draft.rentals).sort(),Object.entries(draft.packages).sort()]);
 if(savedAccessories&&"cartKey" in savedAccessories&&typeof savedAccessories.cartKey==="string"&&savedAccessories.cartKey!==equipmentKey){
  if(checkoutCartsOverlap(savedAccessories.cartKey,equipmentKey)){
   draft.staleAddons=Object.keys(draft.addons);draft.staleBanners=Object.keys(draft.banners);
  }else{
   draft.addons={};draft.banners={};draft.staleAddons=[];draft.staleBanners=[];draft.names={};
  }
 }
 try{
  draft.setupProducts=readSetupSelection(sessionStorage.getItem(`servonas.setup-selection.${slug}`));
  draft.setupSelected=draft.setupProducts.length>0;
  const power=JSON.parse(sessionStorage.getItem(`servonas.power-answer.${slug}`)??"null");
  draft.powerAnswer=parseBookingDraft({powerAnswer:power}).powerAnswer;
 }catch{/* Legacy session storage may be unavailable. */}
 draft.date=input.normalizePeriod(draft).date;
 return {...draft,...input.normalizePeriod(draft)};
}
function revision():string{
 return typeof crypto!=="undefined"&&crypto.randomUUID?crypto.randomUUID():`${Date.now()}-${Math.random()}`;
}

export function useBookingDraft(input:Seed){
 const key=storageKey(input.slug,input.offer);
 const inputRef=useRef(input);inputRef.current=input;
 const [draft,setDraft]=useState<BookingDraft>(emptyBookingDraft);
 const current=useRef(draft),observed=useRef<string|null>(null),ready=useRef(false),storageAvailable=useRef(true);
 const [hydrated,setHydrated]=useState(false);
 const [refreshVersion,setRefreshVersion]=useState(0);
 const [handoffPending,setHandoffPending]=useState(false);
 const read=useCallback(()=>{try{return readBookingDraft(localStorage.getItem(key));}catch{return null;}},[key]);
 const adopt=useCallback((entry:BookingDraftEnvelope)=>{
  observed.current=entry.revision;
  const allowed=new Set(inputRef.current.inventoryIds);
  const next={...entry.draft,...inputRef.current.normalizePeriod(entry.draft),
   rentals:Object.fromEntries(Object.entries(entry.draft.rentals).filter(([id])=>allowed.has(id)))};
  current.current=next;setDraft(next);
 },[]);
 const save=useCallback((next:BookingDraft)=>{
  const entry:BookingDraftEnvelope={version:1,revision:revision(),updatedAt:Date.now(),draft:next};
  try{localStorage.setItem(key,JSON.stringify(entry));}catch{storageAvailable.current=false;}
  observed.current=entry.revision;current.current=next;setDraft(next);
 },[key]);
 const ensureCurrent=useCallback(()=>{
  if(!storageAvailable.current)return ready.current;
  const latest=read();
  if(latest&&latest.revision!==observed.current){
   adopt(latest);setRefreshVersion(value=>value+1);return false;
  }
  return ready.current;
 },[read,adopt]);
 const markHandoff=useCallback(()=>{
  try{localStorage.setItem(key+".handoff",observed.current??"");}catch{}
  setHandoffPending(true);
 },[key]);
 const checkHandoff=useCallback(()=>{
  try{
   const marker=localStorage.getItem(key+".handoff");
   if(marker===null){setHandoffPending(false);return;}
   const latest=read();
   if(latest&&latest.revision!==marker){
    localStorage.removeItem(key+".handoff");setHandoffPending(false);
   }else setHandoffPending(true);
  }catch{}
 },[key,read]);
 useEffect(()=>{
  ready.current=false;setHydrated(false);
  const saved=read();
  let handoff=readBookingHandoff(new URL(location.href).searchParams.get("bookingDraftHandoff"),Date.now());
  try{
   const navigation=performance.getEntriesByType("navigation")[0];
   const historyEntry=Boolean(navigation&&"type" in navigation&&navigation.type!=="navigate");
   const consumed:unknown=JSON.parse(sessionStorage.getItem("servonas.booking-handoffs")??"[]");
   if(historyEntry||(handoff&&Array.isArray(consumed)&&consumed.includes(handoff.id)))handoff=null;
   if(handoff){
    const ids=Array.isArray(consumed)?consumed.filter((id):id is string=>typeof id==="string"):[];
    sessionStorage.setItem("servonas.booking-handoffs",JSON.stringify([...ids,handoff.id].slice(-32)));
   }
   const url=new URL(location.href);
   if(url.searchParams.has("bookingDraftHandoff")){
    url.searchParams.delete("bookingDraftHandoff");
    url.searchParams.delete("cartState");url.searchParams.delete("dateState");
    history.replaceState(history.state,"",url);
   }
  }catch{handoff=null;}
  if(handoff&&(!saved||handoff.createdAt>=saved.updatedAt)){
   const next=chooseBookingDraft(saved,emptyBookingDraft(),handoff);
   const allowed=new Set(inputRef.current.inventoryIds);
   save({...next,...inputRef.current.normalizePeriod(next),
    rentals:Object.fromEntries(Object.entries(next.rentals).filter(([id])=>allowed.has(id)))});
  }else if(saved)adopt(saved);
  else save(legacySeed(inputRef.current));
  // Product links add a selection once per history entry. Checkout URLs only seed missing drafts.
  try{
   const {initialItemId,initialPackageId,inventoryIds}=inputRef.current;
   const marker=`servonasBookingSeed:${key}`;
   const navigation=performance.getEntriesByType("navigation")[0];
   const isHistory=Boolean(navigation&&"type" in navigation&&(navigation.type==="back_forward"||navigation.type==="reload"));
   const url=new URL(location.href);
   const explicitDate=url.searchParams.has("date")&&!url.searchParams.has("dateState")?inputRef.current.initialDateState:undefined;
   if(!history.state?.[marker]&&!isHistory&&(initialItemId||initialPackageId||explicitDate?.date)){
    const next={...current.current,rentals:{...current.current.rentals},packages:{...current.current.packages}};
    if(initialItemId&&inventoryIds.includes(initialItemId)&&!next.rentals[initialItemId])next.rentals[initialItemId]=1;
    if(initialPackageId&&!next.packages[initialPackageId])next.packages[initialPackageId]=1;
    if(explicitDate?.date){
     const period=inputRef.current.normalizePeriod({...next,...explicitDate,date:explicitDate.date});
     Object.assign(next,period);
    }
    save(next);
    history.replaceState({...history.state,[marker]:true},"");
   }
  }catch{/* History state may be unavailable. */}
  // A previous embedded checkout may have left a handoff marker behind when
  // its host ignored the navigation message. The saved draft remains current.
  try{localStorage.removeItem(key+".handoff");}catch{}
  ready.current=true;setHydrated(true);checkHandoff();
  const refresh=()=>{
   const latest=read();
   if(latest&&latest.revision!==observed.current)adopt(latest);
  };
  const restore=()=>{refresh();checkHandoff();setRefreshVersion(value=>value+1);};
  const storage=(event:StorageEvent)=>{if(event.key===key||event.key===key+".handoff"){
   refresh();checkHandoff();setRefreshVersion(value=>value+1);
  }};
  window.addEventListener("pageshow",restore);
  window.addEventListener("popstate",restore);
  window.addEventListener("storage",storage);
  return ()=>{ready.current=false;window.removeEventListener("pageshow",restore);
   window.removeEventListener("popstate",restore);window.removeEventListener("storage",storage);};
 },[key,read,adopt,save,checkHandoff]);
 const fieldSetter=useCallback(<K extends keyof BookingDraft>(field:K):Dispatch<SetStateAction<BookingDraft[K]>>=>
  value=>{
   if(!ready.current)return;
   try{
    const marker=localStorage.getItem(key+".handoff");
    if(marker!==null){
     const latest=read();
     if(!latest||latest.revision===marker)return;
     localStorage.removeItem(key+".handoff");
    }
   }catch{}
   const latest=read();
   if(storageAvailable.current&&!bookingDraftMayWrite(observed.current,latest?.revision??null)){
    if(latest){adopt(latest);setRefreshVersion(value=>value+1);}
    return;
   }
   const old=current.current[field];
   const next=typeof value==="function"?(value as (previous:BookingDraft[K])=>BookingDraft[K])(old):value;
   if(Object.is(old,next))return;
   save({...current.current,[field]:next});
  },[key,read,adopt,save]);
 const setters=useMemo(()=>({
  setDate:fieldSetter("date"),setEndDate:fieldSetter("endDate"),setStartTime:fieldSetter("startTime"),setEndTime:fieldSetter("endTime"),
  setQuantities:fieldSetter("rentals"),setPackages:fieldSetter("packages"),setCustomerAddonQuantities:fieldSetter("addons"),
  setThemedBannerSelections:fieldSetter("banners"),setStaleAddonSelections:fieldSetter("staleAddons"),
  setStaleBannerSelections:fieldSetter("staleBanners"),setAccessoryNames:fieldSetter("names"),
  setOperatorSelections:fieldSetter("operators"),setOptionSelections:fieldSetter("options"),
  setSetupSelected:fieldSetter("setupSelected"),setSelectedSetupProductIds:fieldSetter("setupProducts"),
  setPowerAnswer:fieldSetter("powerAnswer")
 }),[fieldSetter]);
 return {draft,hydrated,refreshVersion,handoffPending,markHandoff,ensureCurrent,...setters};
}
