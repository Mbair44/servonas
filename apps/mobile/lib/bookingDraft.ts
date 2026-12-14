import {useCallback, useEffect, useState} from "react";
import type {MobileCustomerAddress, MobileCustomer, MobileRentalQuotePreviewData, MobileServiceJobPreviewData} from "@servonas/shared";

export type BookingKind="rental"|"service";
export type DraftRentalLine={inventoryItemId:string;quantity:number};export type DraftAddonLine={addonId:string;quantity:number};
export type DraftDelivery={address:string;city:string;state:string;postalCode:string;country:string};
export type BookingDraft={businessId:string;kind:BookingKind|null;customer:MobileCustomer|null;address:MobileCustomerAddress|null;rentalLines:DraftRentalLine[];bundleId:string|null;setupProductIds:string[];addonLines:DraftAddonLine[];rentalRequestKey:string|null;serviceRequestKey:string|null;serviceId:string|null;serviceTitle:string;serviceDurationMinutes:number;staffSubtotalCents:number;staffTaxCents:number;staffDiscountCents:number;paymentStatus:"unpaid"|"pending"|"partially_paid"|"paid"|"refunded"|"void";eventDate:string;eventStartTime:string;pickupDate:string;pickupTime:string;delivery:DraftDelivery|null;technicianProfileIds:string[];rentalQuote:MobileRentalQuotePreviewData|null;servicePreview:MobileServiceJobPreviewData|null};
const drafts=new Map<string,BookingDraft>();
const blank=(businessId:string):BookingDraft=>({businessId,kind:null,customer:null,address:null,rentalLines:[],bundleId:null,setupProductIds:[],addonLines:[],rentalRequestKey:null,serviceRequestKey:null,serviceId:null,serviceTitle:"",serviceDurationMinutes:60,staffSubtotalCents:0,staffTaxCents:0,staffDiscountCents:0,paymentStatus:"unpaid",eventDate:"",eventStartTime:"",pickupDate:"",pickupTime:"",delivery:null,technicianProfileIds:[],rentalQuote:null,servicePreview:null});

/** In-memory, tenant-keyed drafts survive wizard navigation but never cross workspaces. */
export function useBookingDraft(businessId:string){
 const [draft,setDraftState]=useState<BookingDraft>(()=>drafts.get(businessId)??blank(businessId));
 useEffect(()=>{setDraftState(drafts.get(businessId)??blank(businessId));},[businessId]);
 const setDraft=useCallback((update:Partial<BookingDraft>)=>setDraftState(current=>{const next={...current,...update,businessId};drafts.set(businessId,next);return next;}),[businessId]);
 const clear=useCallback(()=>{drafts.delete(businessId);setDraftState(blank(businessId));},[businessId]);
 return {draft,setDraft,clear};
}

export function clearBookingDraftForWorkspace(businessId:string){drafts.delete(businessId);}
