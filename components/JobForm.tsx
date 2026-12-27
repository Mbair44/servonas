"use client";

import {AdminPromotionField} from "./AdminPromotionField";
import {CompletionDialog,type CompletionEquipment} from "./CompleteJobButton";
import type {DiscountSnapshot} from "@/lib/discounts";
import { startTransition, useActionState, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { JobActionState } from "@/app/app/[businessSlug]/jobs/actions";
import { jobPriorities, jobStatuses, paymentStatuses } from "@/lib/jobValidation";

type Customer = { id: string; first_name: string; last_name: string; company_name?: string | null };
type Location = { id: string; customer_id: string; location_name: string; street_address: string; city: string; state: string; default_technician_id?:string|null };
type Service = { id: string; name: string; duration_minutes?: number | null };
type Technician = { id: string; preferred_name: string };
type PriorJob = {id:string;job_number:number;title:string;customer_id:string;starts_at:string|null};
type RentalBookingItem={id:string;inventory_item_id:string;quantity:number;name:string};
type RentalInventoryItem={id:string;name:string};
type Job = Record<string, string | number | boolean | string[] | null | undefined>;

function JobSectionIcon({name}:{name:"details"|"schedule"|"billing"|"notes"}){
 const paths={
  details:<><path d="M9 5h6"/><path d="M9 9h6"/><path d="M9 13h4"/><path d="M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/></>,
  schedule:<><path d="M7 2v3M17 2v3M3 9h18"/><rect x="3" y="4" width="18" height="17" rx="2"/><path d="m8 15 2.5 2.5L16 12"/></>,
  billing:<><rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 9h19M7 15h3"/></>,
  notes:<><path d="M5 3h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H9l-5 3v-3a2 2 0 0 1-1-1.73V5a2 2 0 0 1 2-2Z"/><path d="M8 8h8M8 12h6"/></>,
 };
 return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

export default function JobForm({
  id, action, customers, locations, services, technicians, priorJobs=[], rentalBookingItems=[], rentalInventory=[], job, submitLabel, defaultCustomerId = "", defaultStartAt="", source="dashboard", onCancel, rentalDatePricing, linkedRentalBooking=false, hideBilling=false, completion,
}: {
  id?:string;
  action: (state: JobActionState, formData: FormData) => Promise<JobActionState>;
  customers: Customer[]; locations: Location[]; services: Service[]; technicians: Technician[];priorJobs?:PriorJob[];rentalBookingItems?:RentalBookingItem[];rentalInventory?:RentalInventoryItem[];
  job?: Job; submitLabel: string; defaultCustomerId?: string; defaultStartAt?:string;source?:string; onCancel?:()=>void; rentalDatePricing?:{slug:string;bookingId:string}; linkedRentalBooking?:boolean; hideBilling?:boolean;
  completion?:CompletionEquipment & {reportAction:(form:FormData)=>void|Promise<void>};
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const formRef=useRef<HTMLFormElement>(null);
  const [completionOpen,setCompletionOpen]=useState(false);
  const previousStatus=useRef(String(job?.status??"draft"));
  function selectStatus(status:string){
    if(status==="completed"&&completion&&previousStatus.current!=="completed")setCompletionOpen(true);
    else if(status!=="completed")previousStatus.current=status;
    updateValue("status",status);
  }
  function cancelCompletion(){setCompletionOpen(false);updateValue("status",previousStatus.current);}
  function confirmCompletion(confirmation:FormData){
    if(!formRef.current||pending)return;
    if(pricingChangeBlocked){cancelCompletion();return;}
    if(!formRef.current.reportValidity()){cancelCompletion();return;}
    const data=new FormData(formRef.current);
    confirmation.forEach((value,key)=>data.set(key,value));
    setCompletionOpen(false);
    startTransition(()=>formAction(data));
  }
  const initialValues = useMemo(()=>({
    requestKey:"",
    status:String(job?.status ?? "draft"),
    source:String(job?.booking_source ?? source),
    title:String(job?.title ?? ""),
    customerId:String(job?.customer_id ?? defaultCustomerId),
    serviceLocationId:String(job?.service_location_id ?? ""),
    serviceId:String(job?.service_id ?? ""),
    scheduleCommitment:String(job?.schedule_commitment ?? "fixed"),
    startsAt:String(job?.starts_at_local ?? defaultStartAt),
    endsAt:String(job?.ends_at_local ?? ""),
    arrivalWindowStart:String(job?.arrival_window_start_local ?? ""),
    arrivalWindowEnd:String(job?.arrival_window_end_local ?? ""),
    estimatedDurationMinutes:String(job?.estimated_duration_minutes ?? ""),
    priority:String(job?.priority ?? "normal"),
    subtotal:String(job?.subtotal ?? 0),
    taxAmount:String(job?.tax_amount ?? 0),
    discountAmount:String(job?.discount_amount ?? 0),
    paymentStatus:String(job?.payment_status ?? "unpaid"),
    description:String(job?.description ?? ""),
    customerNotes:String(job?.customer_notes ?? ""),
    internalNotes:String(job?.internal_notes ?? ""),
    returnVisitForJobId:String(job?.return_visit_for_job_id ?? ""),
    returnVisitReason:String(job?.return_visit_reason ?? ""),
    isReturnVisit:job?.is_return_visit===true?"on":"",
    pricingMode:"keep_original",
    customPricingReason:"",
  }),[defaultCustomerId,defaultStartAt,job,source]);
  const [formValues,setFormValues]=useState<Record<string,string>>({...initialValues});
  useEffect(()=>{if(state.values)setFormValues(current=>({...current,...state.values}));},[state.values]);
  const updateValue=(name:string,value:string)=>setFormValues(current=>({...current,[name]:value}));
  const initialCustomer = state.values?.customerId ?? String(job?.customer_id ?? defaultCustomerId);
  const [customerId, setCustomerId] = useState(initialCustomer);
  const initialLocation = state.values?.serviceLocationId ?? String(job?.service_location_id ?? "");
  const [locationId,setLocationId]=useState(initialLocation);
  const [serviceId,setServiceId]=useState(state.values?.serviceId??String(job?.service_id??""));
  const initialTechnicianIds = state.technicianIds ?? (Array.isArray(job?.technician_ids) ? job.technician_ids : job?.assigned_technician_id ? [String(job.assigned_technician_id)] : []);
  const [technicianIds,setTechnicianIds]=useState<string[]>(initialTechnicianIds);
  const isCreate=!job;
  const [startsAt,setStartsAt]=useState(state.values?.startsAt??String(job?.starts_at_local??defaultStartAt));
  const [endsAt,setEndsAt]=useState(state.values?.endsAt??String(job?.ends_at_local??""));
  const [duration,setDuration]=useState(state.values?.estimatedDurationMinutes??String(job?.estimated_duration_minutes??""));
  const [arrivalPreset,setArrivalPreset]=useState(isCreate?"exact":"custom");
  const [customArrivalStart,setCustomArrivalStart]=useState(state.values?.arrivalWindowStart??String(job?.arrival_window_start_local??""));
  const [customArrivalEnd,setCustomArrivalEnd]=useState(state.values?.arrivalWindowEnd??String(job?.arrival_window_end_local??""));
  const [arrivalStart,setArrivalStart]=useState(customArrivalStart),[arrivalEnd,setArrivalEnd]=useState(customArrivalEnd);
  const technicianTouched=useRef(false);
  const initialCommitment=state.values?.scheduleCommitment??String(job?.schedule_commitment??"fixed");
  const [fixedTime,setFixedTime]=useState(initialCommitment!=="flexible");
  const [returnVisit,setReturnVisit]=useState(state.values?.isReturnVisit==="on"||job?.is_return_visit===true);
  const requestKey = useRef(typeof crypto === "undefined" ? "" : crypto.randomUUID());
  const value = useCallback((name: string, fallback = "") => formValues[name] ?? fallback,[formValues]);
  const [subtotal,setSubtotal]=useState(value("subtotal",String(job?.subtotal??0))),[tax,setTax]=useState(value("taxAmount",String(job?.tax_amount??0))),[discount,setDiscount]=useState(value("discountAmount",String(job?.discount_amount??0)));
  const [bookingItemId,setBookingItemId]=useState(state.values?.bookingItemId??rentalBookingItems[0]?.id??"");
  const initialDateKey=`${String(job?.starts_at_local??"").slice(0,10)}:${String(job?.ends_at_local??"").slice(0,10)}`;
  const proposedDateKey=`${startsAt.slice(0,10)}:${endsAt.slice(0,10)}`;
  const [dateReview,setDateReview]=useState<any>(null);
  const [pricingMode,setPricingMode]=useState(state.values?.pricingMode??"keep_original");
  const [customPricingReason,setCustomPricingReason]=useState(state.values?.customPricingReason??"");
  useEffect(()=>{if(!rentalDatePricing||proposedDateKey===initialDateKey){setDateReview(null);return;}const controller=new AbortController();setDateReview({loading:true});fetch(`/api/rental-booking-pricing/${encodeURIComponent(rentalDatePricing.slug)}/${encodeURIComponent(rentalDatePricing.bookingId)}`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({rentalDate:startsAt.slice(0,10),rentalEndDate:endsAt.slice(0,10)}),signal:controller.signal}).then(async response=>{const result=await response.json();if(!response.ok)throw new Error(result.error||"Price preview unavailable.");setDateReview(result);}).catch(error=>{if(error?.name!=="AbortError")setDateReview({error:error instanceof Error?error.message:"Price preview unavailable."});});return()=>controller.abort();},[endsAt,initialDateKey,proposedDateKey,rentalDatePricing,startsAt]);
  const selectedBookingItem=rentalBookingItems.find(item=>item.id===bookingItemId)??rentalBookingItems[0];
  const [replacementInventoryItemId,setReplacementInventoryItemId]=useState(state.values?.rentalInventoryItemId??selectedBookingItem?.inventory_item_id??"");
  const error = (name: string) => state.fieldErrors?.[name]
    ? <small className="crm-field-error">{state.fieldErrors[name]}</small> : null;
  const customerLocations = useMemo(
    () => locations.filter((location) => !customerId || location.customer_id === customerId),
    [locations, customerId],
  );
  useEffect(()=>{
    setCustomerId(value("customerId",String(job?.customer_id ?? defaultCustomerId)));
    setLocationId(value("serviceLocationId",String(job?.service_location_id ?? "")));
    setServiceId(value("serviceId",String(job?.service_id ?? "")));
    setTechnicianIds(state.technicianIds ?? (Array.isArray(job?.technician_ids) ? job.technician_ids : job?.assigned_technician_id ? [String(job.assigned_technician_id)] : []));
    setStartsAt(value("startsAt",String(job?.starts_at_local ?? defaultStartAt)));
    setEndsAt(value("endsAt",String(job?.ends_at_local ?? "")));
    setDuration(value("estimatedDurationMinutes",String(job?.estimated_duration_minutes ?? "")));
    setCustomArrivalStart(value("arrivalWindowStart",String(job?.arrival_window_start_local ?? "")));
    setCustomArrivalEnd(value("arrivalWindowEnd",String(job?.arrival_window_end_local ?? "")));
    setSubtotal(value("subtotal",String(job?.subtotal ?? 0)));
    setTax(value("taxAmount",String(job?.tax_amount ?? 0)));
    setDiscount(value("discountAmount",String(job?.discount_amount ?? 0)));
    setReturnVisit(value("isReturnVisit",job?.is_return_visit===true?"on":"")==="on");
  },[defaultCustomerId,defaultStartAt,job,state.technicianIds,state.values,value]);
  useEffect(()=>{
    if(customerLocations.length===1){
      setLocationId(customerLocations[0].id);
    }else if(locationId&&!customerLocations.some(location=>location.id===locationId)){
      setLocationId("");
    }
  },[customerLocations,locationId]);
  useEffect(()=>{
    if(job||technicianTouched.current||!customerId||!locationId||!serviceId)return;
    const location=customerLocations.find(item=>item.id===locationId);
    const suggested=location?.default_technician_id&&technicians.some(item=>item.id===location.default_technician_id)
      ?location.default_technician_id:technicians.length===1?technicians[0].id:"";
    if(suggested)setTechnicianIds([suggested]);
  },[customerId,customerLocations,job,locationId,serviceId,technicians]);
  useEffect(()=>{
    if(job||duration||!serviceId)return;
    const serviceDuration=services.find(service=>service.id===serviceId)?.duration_minutes;
    if(serviceDuration&&serviceDuration>0)setDuration(String(serviceDuration));
  },[duration,job,serviceId,services]);
  useEffect(()=>{
    if(job||!startsAt||!duration)return;
    const durationMinutes=Number(duration);
    if(!Number.isFinite(durationMinutes)||durationMinutes<=0)return;
    const start=new Date(startsAt);
    if(Number.isNaN(start.getTime()))return;
    start.setMinutes(start.getMinutes()+durationMinutes);
    const pad=(value:number)=>String(value).padStart(2,"0");
    const nextEnd=`${start.getFullYear()}-${pad(start.getMonth()+1)}-${pad(start.getDate())}T${pad(start.getHours())}:${pad(start.getMinutes())}`;
    setEndsAt(nextEnd);
    updateValue("endsAt",nextEnd);
  },[duration,job,startsAt]);
  useEffect(()=>{
    if(!isCreate||!startsAt){if(isCreate){setArrivalStart("");setArrivalEnd("");}return;}
    if(arrivalPreset==="custom"){setArrivalStart(customArrivalStart);setArrivalEnd(customArrivalEnd);return;}
    const start=new Date(startsAt);if(Number.isNaN(start.getTime()))return;
    const pad=(number:number)=>String(number).padStart(2,"0"),format=(date:Date)=>`${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
    const from=new Date(start),to=new Date(start);
    if(arrivalPreset==="30"){from.setMinutes(from.getMinutes()-30);to.setMinutes(to.getMinutes()+30);}
    else if(arrivalPreset==="60"){from.setHours(from.getHours()-1);to.setHours(to.getHours()+1);}
    else if(arrivalPreset==="120"){from.setHours(from.getHours()-2);to.setHours(to.getHours()+2);}
    else if(arrivalPreset==="morning"){from.setHours(8,0,0,0);to.setHours(12,0,0,0);}
    else if(arrivalPreset==="afternoon"){from.setHours(12,0,0,0);to.setHours(17,0,0,0);}
    setArrivalStart(format(from));setArrivalEnd(format(to));
  },[arrivalPreset,customArrivalEnd,customArrivalStart,isCreate,startsAt]);
  const total=Math.max(0,(Number(subtotal)||0)+(Number(tax)||0)-(Number(discount)||0));
  const billingLocked=Boolean(linkedRentalBooking);
  // Keep existing pricing (selected) is the safe default for date-only rescheduling.
  // This save will not change financial records.
  const pricingChangeBlocked=Boolean(rentalDatePricing&&proposedDateKey!==initialDateKey&&pricingMode!=="keep_original");
  return <><style jsx global>{`.job-schedule-section .workspace-notice.warning{display:block;align-items:initial;justify-content:initial;overflow:visible;min-width:0;width:100%;box-sizing:border-box}.job-schedule-section .job-pricing-mode{display:grid;gap:10px;margin:14px 0;padding:0;border:0}.job-schedule-section .job-pricing-mode label{display:grid;grid-template-columns:auto minmax(0,1fr);grid-template-rows:auto auto;column-gap:8px;align-items:start;min-width:0}.job-schedule-section .job-pricing-mode label input{grid-row:1 / span 2;width:16px;min-height:16px;margin-top:2px}.job-schedule-section .job-pricing-mode label small{grid-column:2;line-height:1.35;white-space:normal;overflow-wrap:anywhere}.job-schedule-section .job-pricing-mode legend{margin:0 0 6px;font-size:.76rem;font-weight:850}.job-schedule-section .workspace-notice.warning textarea{width:100%;min-width:0;box-sizing:border-box}.job-billing-locked{display:grid;gap:4px;align-items:start!important;justify-content:start!important}.job-billing-locked span{font-weight:600;line-height:1.4}.job-billing-locked-field{display:grid;align-content:center;gap:3px;min-height:43px;padding:9px 12px;border:1px solid #c8d3e2;border-radius:9px;background:#f4f6f9;color:#344054}.job-billing-locked-field span,.job-billing-locked-field small{font-size:.68rem;color:#667085}.job-billing-locked-field strong{font-size:.74rem}@media(max-width:760px){.job-schedule-section .job-pricing-mode{gap:12px}}`}</style><form ref={formRef} id={id} action={formAction} onSubmit={event=>{if(completion&&value("status")==="completed"&&job?.status!=="completed"){event.preventDefault();setCompletionOpen(true);}}} className={`job-form${onCancel?" job-drawer-form":""}`}>
    {state.error && <div className="workspace-notice error wide" role="alert">{state.error}</div>}
    {state.warning&&<div className="workspace-notice warning wide" role="alert"><strong>Scheduling notice</strong><p>{state.warning}</p><p>You can create this job anyway or cancel and return to the previous screen.</p><div className="job-warning-actions"><button className="sv-button" name="overrideMinimumNotice" value="true" disabled={pending}>{pending?"Creating…":"Create job anyway"}</button><button type="button" className="sv-button sv-secondary" onClick={onCancel??(()=>window.history.back())}>Cancel</button></div></div>}
    {!job && <input type="hidden" name="requestKey" value={requestKey.current}/>} 
    {isCreate&&<><input type="hidden" name="status" value="draft"/><input type="hidden" name="source" value={source}/></>}
    <fieldset className="job-form-section job-details-section"><legend><i><JobSectionIcon name="details"/></i><span><strong>Job details</strong><small>Add the basics about this job.</small></span></legend><div className="job-form-grid">
      <label className="wide">Job title <b className="required-mark">Required</b><input required name="title" value={value("title", String(job?.title ?? ""))} onChange={event=>updateValue("title",event.target.value)} placeholder="AC repair, landscape cleanup, annual inspection…"/>{error("title")}</label>
      <label>Customer <b className="required-mark">Required</b><select required name="customerId" value={customerId} onChange={(event) => {setCustomerId(event.target.value);updateValue("customerId",event.target.value);}}><option value="">Choose customer</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.company_name || `${customer.first_name} ${customer.last_name}`}</option>)}</select>{error("customerId")}</label>
      <label>Service location<select name="serviceLocationId" value={locationId} onChange={event=>{setLocationId(event.target.value);updateValue("serviceLocationId",event.target.value);}}><option value="">No saved location</option>{customerLocations.map((location) => <option key={location.id} value={location.id}>{location.location_name} — {location.street_address}, {location.city}</option>)}</select>{error("serviceLocationId")}</label>
      <label>Service<select name="serviceId" value={serviceId} onChange={event=>{setServiceId(event.target.value);updateValue("serviceId",event.target.value);}}><option value="">Custom work</option>{services.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}</select>{error("serviceId")}</label>
      <div className="wide job-technician-picker"><span>Assigned technicians</span><small>Choose everyone working this job. The first selected technician is primary for dispatch.</small>{technicianIds.map(id=><input key={id} type="hidden" name="technicianIds" value={id}/>)}<div>{technicians.map((technician) => { const selectedIndex=technicianIds.indexOf(technician.id); return <label key={technician.id}><input type="checkbox" value={technician.id} checked={selectedIndex>=0} onChange={event=>{technicianTouched.current=true;setTechnicianIds(current=>event.target.checked?[...current,technician.id]:current.filter(id=>id!==technician.id));}}/><span>{technician.preferred_name}{selectedIndex===0?<b>Primary</b>:null}</span></label>; })}{!technicians.length&&<p>No assignable technicians.</p>}</div>{error("technicianIds")}</div>
    </div></fieldset>
    <fieldset className="job-form-section job-schedule-section"><legend><i><JobSectionIcon name="schedule"/></i><span><strong>Schedule &amp; dispatch</strong><small>Set appointment time, arrival flexibility, and priority.</small></span></legend><div className="job-form-grid">
      <input type="hidden" name="scheduleCommitment" value={isCreate?(arrivalPreset==="exact"?"fixed":"flexible"):(fixedTime?"fixed":"flexible")}/>
      {isCreate?<><input type="hidden" name="arrivalWindowStart" value={arrivalStart}/><input type="hidden" name="arrivalWindowEnd" value={arrivalEnd}/></>:<label className="wide job-time-commitment"><input type="checkbox" checked={fixedTime} onChange={event=>setFixedTime(event.target.checked)}/><span><strong>{fixedTime?"Appointment time is set":"Appointment time is flexible"}</strong><small>{fixedTime?"The technician must arrive at this time. Route calculation cannot move this stop.":"Route calculation may place this job anywhere on the selected service day."}</small></span></label>}
      <label>Scheduled start<input name="startsAt" type="datetime-local" aria-invalid={state.fieldErrors?.startsAt?"true":undefined} value={startsAt} onChange={event=>{setStartsAt(event.target.value);updateValue("startsAt",event.target.value);}}/>{error("startsAt")}</label>
      {isCreate&&<label>Scheduled end<input name="endsAt" type="datetime-local" aria-invalid={state.fieldErrors?.endsAt?"true":undefined} value={endsAt} onChange={event=>{setEndsAt(event.target.value);updateValue("endsAt",event.target.value);}}/>{error("endsAt")}<small>Required when you set a scheduled start.</small></label>}
      {isCreate?<label>Arrival window<select aria-invalid={state.fieldErrors?.arrivalWindowStart||state.fieldErrors?.arrivalWindowEnd?"true":undefined} value={arrivalPreset} onChange={event=>setArrivalPreset(event.target.value)}><option value="exact">Exact appointment time</option><option value="30">± 30 minutes</option><option value="60">± 1 hour</option><option value="120">± 2 hours</option><option value="morning">Morning</option><option value="afternoon">Afternoon</option><option value="custom">Custom</option></select><small>{arrivalPreset==="exact"?"Route calculation cannot move this stop.":"Routing can place the visit within this window."}</small></label>:<><label>Scheduled end<input name="endsAt" type="datetime-local" aria-invalid={state.fieldErrors?.endsAt?"true":undefined} value={endsAt} onChange={event=>{setEndsAt(event.target.value);updateValue("endsAt",event.target.value);}}/>{error("endsAt")}</label><label>Arrival window start<input disabled={!fixedTime} name="arrivalWindowStart" type="datetime-local" aria-invalid={state.fieldErrors?.arrivalWindowStart?"true":undefined} value={value("arrivalWindowStart", String(job?.arrival_window_start_local ?? ""))} onChange={event=>updateValue("arrivalWindowStart",event.target.value)}/>{error("arrivalWindowStart")}</label><label>Arrival window end<input disabled={!fixedTime} name="arrivalWindowEnd" type="datetime-local" aria-invalid={state.fieldErrors?.arrivalWindowEnd?"true":undefined} value={value("arrivalWindowEnd", String(job?.arrival_window_end_local ?? ""))} onChange={event=>updateValue("arrivalWindowEnd",event.target.value)}/>{error("arrivalWindowEnd")}</label></>}
      {isCreate&&arrivalPreset==="custom"&&<div className="job-custom-window wide"><label>Window start<input type="datetime-local" value={customArrivalStart} onChange={event=>{setCustomArrivalStart(event.target.value);updateValue("arrivalWindowStart",event.target.value);}}/></label><label>Window end<input type="datetime-local" value={customArrivalEnd} onChange={event=>{setCustomArrivalEnd(event.target.value);updateValue("arrivalWindowEnd",event.target.value);}}/></label></div>}
      {rentalDatePricing&&proposedDateKey!==initialDateKey&&<div className="workspace-notice warning wide" role="status"><strong>Rental rescheduling review</strong><input type="hidden" name="pricingMode" value={pricingMode}/><input type="hidden" name="customPricingReason" value={customPricingReason}/>{dateReview?.loading&&<p>Comparing the current agreed price with catalog pricing for the selected dates…</p>}{dateReview?.error&&<p>{dateReview.error}</p>}{dateReview&&!dateReview.loading&&!dateReview.error&&<><p>Original total <strong>{new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(Number(dateReview.currentTotalCents??0)/100)}</strong>. Proposed catalog estimate <strong>{new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(Number(dateReview.newTotalCents??0)/100)}</strong>. This estimate does not recalculate tax or authorize a financial change.</p><fieldset className="job-pricing-mode"><legend>Pricing for this date change</legend><label><input type="radio" name="pricingModeChoice" value="keep_original" checked={pricingMode==="keep_original"} onChange={()=>setPricingMode("keep_original")}/> Keep Original Pricing <small>Apply the date/reservation change only.</small></label><label><input type="radio" name="pricingModeChoice" value="new_date" checked={pricingMode==="new_date"} onChange={()=>setPricingMode("new_date")}/> Apply New-Date Pricing <small>Preview only. Authoritative tax and financial reconciliation are not available here.</small></label><label><input type="radio" name="pricingModeChoice" value="custom" checked={pricingMode==="custom"} onChange={()=>setPricingMode("custom")}/> Custom Pricing <small>Preview only; owner/admin authorization is checked on the server.</small></label></fieldset>{pricingMode==="custom"&&<label className="wide">Custom pricing reason <textarea required minLength={3} maxLength={500} value={customPricingReason} onChange={event=>setCustomPricingReason(event.target.value)} placeholder="Explain the negotiated price…"/></label>}<p>{pricingMode==="keep_original"?<><strong>Keep Original Pricing is selected.</strong> Existing discounts, tax snapshot, payments and remaining balance remain unchanged.</>:<><strong>Preview only.</strong> Saving with this option is disabled because the current backend cannot safely apply revised financial values.</>}</p></>}</div>}
      <label>Estimated duration (minutes)<input name="estimatedDurationMinutes" type="number" min="1" max="10080" value={duration} onChange={event=>{setDuration(event.target.value);updateValue("estimatedDurationMinutes",event.target.value);}} placeholder="60"/></label>
      <label>Priority<select name="priority" value={value("priority", String(job?.priority ?? "normal"))} onChange={event=>updateValue("priority",event.target.value)}>{jobPriorities.map((priority) => <option key={priority} value={priority}>{priority}</option>)}</select>{error("priority")}</label>
      {!isCreate&&<><label>Status<select name="status" value={value("status", String(job?.status ?? "draft"))} onChange={event=>selectStatus(event.target.value)}>{jobStatuses.filter(status=>status!=="completed"||Boolean(completion)||job?.status==="completed").map((status) => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}</select>{error("status")}</label><label>Source<input name="source" value={value("source", String(job?.booking_source ?? "dashboard"))} onChange={event=>updateValue("source",event.target.value)}/></label></>}
      <label className="wide job-return-visit"><input type="checkbox" name="isReturnVisit" checked={returnVisit} onChange={event=>setReturnVisit(event.target.checked)}/><span><strong>Mark as a return visit</strong><small>Use this for a callback or additional visit related to work already performed.</small></span></label>
      {returnVisit&&<><label className="wide">Original job <small>Optional</small><select name="returnVisitForJobId" value={value("returnVisitForJobId",String(job?.return_visit_for_job_id??""))} onChange={event=>updateValue("returnVisitForJobId",event.target.value)}><option value="">Not linked to a specific job</option>{priorJobs.filter(item=>item.customer_id===customerId&&item.id!==job?.id).map(item=><option key={item.id} value={item.id}>#{item.job_number} · {item.title}{item.starts_at?` · ${new Date(item.starts_at).toLocaleDateString()}`:""}</option>)}</select>{error("returnVisitForJobId")}</label><label className="wide">Return-visit reason <small>Optional</small><textarea name="returnVisitReason" rows={2} maxLength={1000} value={value("returnVisitReason",String(job?.return_visit_reason??""))} onChange={event=>updateValue("returnVisitReason",event.target.value)} placeholder="Warranty callback, issue continued, follow-up repair…"/></label></>}
    </div></fieldset>
    {!hideBilling&&<fieldset className="job-form-section job-billing-section"><legend><i><JobSectionIcon name="billing"/></i><span><strong>Billing</strong><small>Set the job value and payment status.</small></span></legend><div className="job-form-grid job-billing-grid">
      {rentalBookingItems.length>0&&<><label>Booked rental<select name="bookingItemId" value={bookingItemId} onChange={event=>{const nextId=event.target.value,nextItem=rentalBookingItems.find(item=>item.id===nextId);setBookingItemId(nextId);setReplacementInventoryItemId(nextItem?.inventory_item_id??"");}}>{rentalBookingItems.map(item=><option key={item.id} value={item.id}>{item.name}{item.quantity>1?` × ${item.quantity}`:""}</option>)}</select></label><label>Replacement rental<select name="rentalInventoryItemId" value={replacementInventoryItemId} onChange={event=>setReplacementInventoryItemId(event.target.value)}>{rentalInventory.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select><small>The replacement must be available for this booking&apos;s existing rental period.</small>{error("rentalInventoryItemId")}</label></>}
      {billingLocked&&<div className="workspace-notice warning wide job-billing-locked" role="note"><strong>Pricing is locked to the original booking.</strong><span>Financial changes are not available through this editor. Update the date, notes, assignment, or other nonfinancial job details here.</span></div>}
      <label>Subtotal<input name="subtotal" type="number" min="0" step="0.01" value={subtotal} readOnly={billingLocked} onChange={event=>setSubtotal(event.target.value)}/></label>
      <label>Tax<input name="taxAmount" type="number" min="0" step="0.01" value={tax} readOnly={billingLocked} onChange={event=>setTax(event.target.value)}/></label>
      {billingLocked?<div className="job-billing-locked-field"><span>Promotion</span><strong>{(job as unknown as {discount_snapshot?:DiscountSnapshot})?.discount_snapshot?.name??"Original booking promotion"}</strong><small>Saved on the original booking.</small></div>:<AdminPromotionField subtotalCents={Math.round(Number(subtotal)*100)} customerId={customerId} initialSnapshot={(job as unknown as {discount_snapshot?:DiscountSnapshot})?.discount_snapshot} onDiscount={cents=>setDiscount(String(cents/100))}/>}
      <label>Discount<input name="discountAmount" type="number" min="0" step="0.01" value={discount} readOnly={billingLocked} onChange={event=>setDiscount(event.target.value)}/>{error("money")}</label>
      <div className="job-calculated-total"><span>Total</span><strong>{new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(total)}</strong></div>
      <label>Payment status{billingLocked&&<input type="hidden" name="paymentStatus" value={String(job?.payment_status ?? "unpaid")}/>}<select name="paymentStatus" disabled={billingLocked} value={value("paymentStatus", String(job?.payment_status ?? "unpaid"))} onChange={event=>updateValue("paymentStatus",event.target.value)}>{paymentStatuses.map((status) => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}</select>{error("paymentStatus")}</label>
    </div></fieldset>}
    <fieldset className="job-form-section job-notes-section"><legend><i><JobSectionIcon name="notes"/></i><span><strong>Notes</strong><small>Record the scope and choose what the customer can see.</small></span></legend><div className="job-form-grid job-notes-grid">
      <label>Description<textarea name="description" rows={3} value={value("description", String(job?.description ?? ""))} onChange={event=>updateValue("description",event.target.value)} placeholder="What work will be done?"/></label>
      <label>Customer-visible notes<textarea name="customerNotes" rows={3} value={value("customerNotes", String(job?.customer_notes ?? ""))} onChange={event=>updateValue("customerNotes",event.target.value)} placeholder="What the customer will see"/></label>
      <label>Internal notes<textarea name="internalNotes" rows={3} value={value("internalNotes", String(job?.internal_notes ?? ""))} onChange={event=>updateValue("internalNotes",event.target.value)} placeholder="Only your team will see"/></label>
    </div></fieldset>
    {!state.warning&&(!isCreate||!onCancel)&&<footer className="job-form-footer">{onCancel&&<button type="button" className="sv-button sv-secondary" onClick={onCancel}>Cancel</button>}<button className="sv-button" disabled={pending||pricingChangeBlocked}>{pending ? "Saving…" : pricingChangeBlocked ? "Preview only — choose Keep Original Pricing" : submitLabel}</button></footer>}
  </form>{completionOpen&&completion&&<CompletionDialog {...completion} action={confirmCompletion} onClose={cancelCompletion}/>}</>;
}
