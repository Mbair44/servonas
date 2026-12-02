import {useCallback, useEffect, useState} from "react";
import type {MobileCustomerAddress, MobileCustomer} from "@servonas/shared";

export type BookingKind="rental"|"service";
export type BookingDraft={businessId:string;kind:BookingKind|null;customer:MobileCustomer|null;address:MobileCustomerAddress|null};
const drafts=new Map<string,BookingDraft>();
const blank=(businessId:string):BookingDraft=>({businessId,kind:null,customer:null,address:null});

/** In-memory, tenant-keyed drafts survive wizard navigation but never cross workspaces. */
export function useBookingDraft(businessId:string){
 const [draft,setDraftState]=useState<BookingDraft>(()=>drafts.get(businessId)??blank(businessId));
 useEffect(()=>{setDraftState(drafts.get(businessId)??blank(businessId));},[businessId]);
 const setDraft=useCallback((update:Partial<BookingDraft>)=>setDraftState(current=>{const next={...current,...update,businessId};drafts.set(businessId,next);return next;}),[businessId]);
 const clear=useCallback(()=>{drafts.delete(businessId);setDraftState(blank(businessId));},[businessId]);
 return {draft,setDraft,clear};
}

export function clearBookingDraftForWorkspace(businessId:string){drafts.delete(businessId);}
