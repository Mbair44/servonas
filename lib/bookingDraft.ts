export type BookingPeriod={date:string;endDate:string;startTime:string;endTime:string};
export type BookingDraft=BookingPeriod&{
 rentals:Record<string,number>;packages:Record<string,number>;addons:Record<string,number>;
 banners:Record<string,string>;staleAddons:string[];staleBanners:string[];names:Record<string,string>;
 operators:Record<string,boolean>;options:Record<string,string>;setupSelected:boolean;setupProducts:string[];
 powerAnswer:{key:string;answer:""|"electricity"|"unsure"|"generator_request"};
};
export const emptyBookingDraft=():BookingDraft=>({
 date:"",endDate:"",startTime:"",endTime:"",rentals:{},packages:{},addons:{},banners:{},
 staleAddons:[],staleBanners:[],names:{},operators:{},options:{},setupSelected:false,setupProducts:[],
 powerAnswer:{key:"",answer:""}
});
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const quantities=(v:unknown):Record<string,number>=>record(v)?Object.fromEntries(Object.entries(v)
 .filter((entry):entry is [string,number]=>typeof entry[1]==="number"&&Number.isInteger(entry[1])&&entry[1]>0&&entry[1]<=10000)):{};
const strings=(v:unknown):string[]=>Array.isArray(v)?v.filter((x):x is string=>typeof x==="string"):[];
const stringMap=(v:unknown):Record<string,string>=>record(v)?Object.fromEntries(Object.entries(v)
 .filter((entry):entry is [string,string]=>typeof entry[1]==="string")):{};

export function parseBookingDraft(value:unknown):BookingDraft {
 const d=emptyBookingDraft();
 if(!record(value))return d;
 for(const key of ["date","endDate","startTime","endTime"] as const)
  if(typeof value[key]==="string")d[key]=value[key];
 d.rentals=quantities(value.rentals);d.packages=quantities(value.packages);d.addons=quantities(value.addons);
 d.banners=stringMap(value.banners);d.names=stringMap(value.names);d.options=stringMap(value.options);
 d.operators=record(value.operators)?Object.fromEntries(Object.entries(value.operators)
  .filter((entry):entry is [string,boolean]=>typeof entry[1]==="boolean")):{};
 d.staleAddons=strings(value.staleAddons);d.staleBanners=strings(value.staleBanners);
 d.setupProducts=strings(value.setupProducts);d.setupSelected=value.setupSelected===true;
 if(record(value.powerAnswer)&&typeof value.powerAnswer.key==="string"&&
  (value.powerAnswer.answer===""||value.powerAnswer.answer==="electricity"||
   value.powerAnswer.answer==="unsure"||value.powerAnswer.answer==="generator_request"))
  d.powerAnswer={key:value.powerAnswer.key,answer:value.powerAnswer.answer};
 return d;
}
export type BookingDraftEnvelope={version:1;revision:string;updatedAt:number;draft:BookingDraft};
export function readBookingDraft(raw:string|null):BookingDraftEnvelope|null {
 try{
  const value:unknown=raw?JSON.parse(raw):null;
  if(!record(value)||value.version!==1||typeof value.revision!=="string"||!record(value.draft))return null;
  return {version:1,revision:value.revision,updatedAt:typeof value.updatedAt==="number"?value.updatedAt:0,draft:parseBookingDraft(value.draft)};
 }catch{return null;}
}
/** URL state is a handoff seed only when no saved draft exists. */
export type BookingDraftHandoff={id:string;createdAt:number;draft:BookingDraft};
export function readBookingHandoff(raw:string|null,now:number):BookingDraftHandoff|null {
 try{
  const value:unknown=raw&&raw.length<=50000?JSON.parse(raw):null;
  if(!record(value)||typeof value.id!=="string"||!value.id||typeof value.createdAt!=="number"||
   !Number.isFinite(value.createdAt)||value.createdAt>now||now-value.createdAt>120000||!record(value.draft))return null;
  return {id:value.id,createdAt:value.createdAt,draft:parseBookingDraft(value.draft)};
 }catch{return null;}
}
export function chooseBookingDraft(saved:BookingDraftEnvelope|null,seed:BookingDraft,handoff?:BookingDraftHandoff|null):BookingDraft {
 if(handoff&&(!saved||handoff.createdAt>=saved.updatedAt))return handoff.draft;
 return saved?.draft??seed;
}
/** A suspended page may write only against the revision it last observed. */
export function bookingDraftMayWrite(observed:string|null,current:string|null):boolean {
 return observed===current;
}
