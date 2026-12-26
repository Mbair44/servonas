"use client";
import Link from "next/link";
import {useEffect,useRef,useState} from "react";
import {useRouter} from "next/navigation";
import {createEmergencyAssistedBooking,previewAssistedDelivery} from "@/app/app/[businessSlug]/assisted-booking/actions";
import {parseGoogleAddressComponents,type GoogleAddressComponent} from "@/lib/googleAddressComponents";
import {assistedMoneyCents,assistedRentalTotals,type AssistedRentalItem} from "@/lib/assistedRentalItems";

type Row={key:number;id:string;quantity:string;price:string};
type AssistedCustomer={id:string;label:string;firstName:string;lastName:string;phone:string;email:string;address:string;city:string;zip:string};
type CustomerDetails=Omit<AssistedCustomer,"id"|"label">;
type AssistedBookingAddon={id:string;name:string;description:string|null;unitPriceCents:number;isTaxable:boolean};
type SetupService={enabled:true;name:string;description:string|null;minimumChargeCents:number;pricesByCategory:Record<string,number>;productOverrides:Record<string,number|null>};
type AssistedPackage={id:string;name:string;description:string|null;weekdayCents:number;weekendCents:number;items:{inventoryItemId:string;quantity:number}[]};
const money=(cents:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
const blankCustomerDetails:CustomerDetails={firstName:"",lastName:"",phone:"",email:"",address:"",city:"Mesa",zip:""};
export function AssistedRentalBookingForm({googleMapsApiKey,slug,items,packages=[],customers,addons,setupService=null,disclosure,requestKey,depositPercent}:{googleMapsApiKey?:string;slug:string;items:(AssistedRentalItem&{category?:string})[];packages?:AssistedPackage[];customers:AssistedCustomer[];addons:AssistedBookingAddon[];setupService?:SetupService|null;disclosure:string;requestKey:string;depositPercent:number}){
 const router=useRouter(),submitting=useRef(false),nextKey=useRef(1);
 const [rows,setRows]=useState<Row[]>([{key:0,id:'',quantity:'1',price:'0.00'}]);
 const [bundleId,setBundleId]=useState(''),[rentalDate,setRentalDate]=useState('');
 const [override,setOverride]=useState(false),[subtotal,setSubtotal]=useState('0.00');
 const [discount,setDiscount]=useState('0'),[delivery,setDelivery]=useState('0');
 const [quote,setQuote]=useState<Awaited<ReturnType<typeof createEmergencyAssistedBooking>>['quote']>();
 const [depositOverride,setDepositOverride]=useState(false),[deposit,setDeposit]=useState('0');
 const [addonQuantities,setAddonQuantities]=useState<Record<string,number>>({});
 const [setupProductIds,setSetupProductIds]=useState<string[]>([]);
 const [error,setError]=useState(''),[pending,setPending]=useState(false);
 const [existingCustomer,setExistingCustomer]=useState(""),[customerDetails,setCustomerDetails]=useState<CustomerDetails>(blankCustomerDetails);
 const addressRef=useRef<HTMLInputElement>(null),lookupVersion=useRef(0),automaticFee=useRef(false);
 const [placeId,setPlaceId]=useState(""),[deliveryStatus,setDeliveryStatus]=useState<"idle"|"loading"|"ready"|"error">("idle");
 const [addressNotice,setAddressNotice]=useState(""),[autoDelivery,setAutoDelivery]=useState(false);
 const [overrideMinimumTotal,setOverrideMinimumTotal]=useState(false);
 const [ruleNotice,setRuleNotice]=useState(""),[ruleLoading,setRuleLoading]=useState(false);
 const clearAddressSelection=()=>{lookupVersion.current++;automaticFee.current=false;setPlaceId("");setDeliveryStatus("idle");setAddressNotice("");setAutoDelivery(false);setDelivery("0");setQuote(undefined);};
 const verifyAddress=async(id:string)=>{
  setPlaceId(id);setQuote(undefined);setDeliveryStatus("loading");setAddressNotice("Verifying address and calculating delivery…");
  const version=++lookupVersion.current;
  try{
   const result=await previewAssistedDelivery(slug,id,id?undefined:customerDetails);
   if(version!==lookupVersion.current)return;
   if(result.error||!result.address||!result.placeId){setDeliveryStatus("error");setAddressNotice(result.error??"Address could not be verified.");return;}
   const verified=result.address;
   setPlaceId(result.placeId);
   setCustomerDetails(current=>({...current,address:[verified.streetAddress,verified.unit].filter(Boolean).join(", "),city:verified.city,zip:verified.postalCode}));
   automaticFee.current=Boolean(result.enabled);setDelivery((result.feeCents/100).toFixed(2));setAutoDelivery(Boolean(result.enabled));setDeliveryStatus("ready");
   setAddressNotice(result.enabled?`Address verified · ${result.distanceMiles} miles · delivery calculated.`:"Address verified. Delivery pricing is not enabled.");
  }catch{if(version===lookupVersion.current){setDeliveryStatus("error");setAddressNotice("Delivery could not be calculated. Try verifying again.");}}
 };
 useEffect(()=>{
  if(!googleMapsApiKey||!addressRef.current)return;
  let disposed=false,listener:{remove?:()=>void}|undefined,script:HTMLScriptElement|null=null;
  const initialize=()=>{
   if(disposed||!addressRef.current)return;
   const maps=(window as typeof window&{google?:{maps?:{places?:{Autocomplete:new(input:HTMLInputElement,options:object)=>{addListener:(name:string,callback:()=>void)=>{remove?:()=>void};getPlace:()=>{place_id?:string;formatted_address?:string;address_components?:GoogleAddressComponent[]}}}}}}).google?.maps;
   if(!maps?.places){setAddressNotice("Google address suggestions could not be loaded. Refresh and try again.");return;}
   const autocomplete=new maps.places.Autocomplete(addressRef.current,{types:["address"],fields:["place_id","formatted_address","address_components"]});
   listener=autocomplete.addListener("place_changed",()=>{
    const place=autocomplete.getPlace();
    if(!place.place_id||!place.formatted_address)return;
    const parsed=parseGoogleAddressComponents(place.address_components,place.formatted_address);
    setCustomerDetails(current=>({...current,address:[parsed.streetAddress,parsed.unit].filter(Boolean).join(", "),city:parsed.city,zip:parsed.postalCode}));
    void verifyAddress(place.place_id);
   });
  };
  const failed=()=>{if(!disposed)setAddressNotice("Google address suggestions could not be loaded. Refresh and try again.");};
  if((window as typeof window&{google?:{maps?:{places?:unknown}}}).google?.maps?.places)initialize();
  else{
   script=document.querySelector<HTMLScriptElement>('script[data-servonas-google-places="true"]');
   if(!script){script=document.createElement("script");script.src=`https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(googleMapsApiKey)}&libraries=places`;script.async=true;script.defer=true;script.dataset.servonasGooglePlaces="true";document.head.appendChild(script);}
   script.addEventListener("load",initialize);script.addEventListener("error",failed);
  }
  return ()=>{disposed=true;listener?.remove?.();script?.removeEventListener("load",initialize);script?.removeEventListener("error",failed);};
 },[googleMapsApiKey,slug]);
 const updateCustomer=(patch:Partial<CustomerDetails>)=>setCustomerDetails(current=>({...current,...patch}));
 const update=(key:number,patch:Partial<Row>)=>setRows(current=>current.map(row=>row.key===key?{...row,...patch}:row));
 let totals:ReturnType<typeof assistedRentalTotals>|null=null;
 let lines:{inventoryItemId:string;quantity:number;unitPriceCents:number}[]=[];
 const selectedAddons=addons.flatMap(addon=>{const quantity=addonQuantities[addon.id]??0;return quantity>0?[{catalogId:addon.id,quantity,addon}]:[];});
 const addonSubtotal=selectedAddons.reduce((sum,selection)=>sum+selection.addon.unitPriceCents*selection.quantity,0);
 try{
  lines=rows.filter(row=>row.id).map(row=>({inventoryItemId:row.id,quantity:Number(row.quantity),unitPriceCents:assistedMoneyCents(row.price)}));
  if(lines.some(line=>!Number.isSafeInteger(line.quantity)||line.quantity<1))throw Error('Invalid quantity');
  const pkg=packages.find(item=>item.id===bundleId);
  const packagePrice=pkg?(rentalDate&&[0,5,6].includes(new Date(rentalDate+'T12:00:00Z').getUTCDay())?pkg.weekendCents:pkg.weekdayCents):0;
  const rentalSubtotal=override&&!bundleId?assistedMoneyCents(subtotal):packagePrice+lines.reduce((sum,line)=>sum+line.unitPriceCents*line.quantity,0);
  totals=assistedRentalTotals(lines,{discount:assistedMoneyCents(discount),delivery:assistedMoneyCents(delivery),tax:0,deposit:0,subtotalOverride:rentalSubtotal+addonSubtotal});
 }catch{/* Invalid/incomplete input remains visible for correction, never submitted as zero. */}
 const deliverySelection=JSON.stringify({items:lines,bundleId,date:rentalDate,overrideMinimumTotal,subtotalOverride:override&&!bundleId?(()=>{try{return assistedMoneyCents(subtotal);}catch{return undefined;}})():undefined});
 useEffect(()=>{
  if(!placeId){setRuleLoading(false);setRuleNotice("");return;}
  let cancelled=false;
  setRuleLoading(true);
  const timer=setTimeout(async()=>{
   try{
    const result=await previewAssistedDelivery(slug,placeId,undefined,JSON.parse(deliverySelection));
    if(cancelled)return;
    if(result.error){setRuleNotice(result.error);return;}
    setRuleNotice("");
    if(result.feeCents!==undefined&&result.enabled){automaticFee.current=true;setDelivery((result.feeCents/100).toFixed(2));setAutoDelivery(true);}
    else{if(automaticFee.current)setDelivery("0");automaticFee.current=false;setAutoDelivery(false);}
   }catch{if(!cancelled)setRuleNotice("Delivery could not be calculated. Verify the address again.");}
   finally{if(!cancelled)setRuleLoading(false);}
  },300);
  return ()=>{cancelled=true;clearTimeout(timer);};
 },[slug,placeId,deliverySelection]);
 const zeroTotal=quote?.totalCents===0,depositValue=depositOverride?deposit:quote?(quote.depositCents/100).toFixed(2):'';
 return <form className="booking-settings-form" onChange={()=>setQuote(undefined)} onSubmit={async event=>{
  event.preventDefault();if(submitting.current||ruleLoading||ruleNotice||deliveryStatus==="loading"||deliveryStatus==="error")return;
  submitting.current=true;setPending(true);setError('');
  const form=new FormData(event.currentTarget,event.nativeEvent.submitter);let navigating=false;
  try{const result=await createEmergencyAssistedBooking(slug,form);if(result.error)setError(result.error);else if(result.quote)setQuote(result.quote);else if(result.url){navigating=true;router.push(result.url);return;}}
  catch{setError('Could not complete the booking. Your entries are preserved; retry to continue the same request.');}
  finally{if(!navigating){submitting.current=false;setPending(false);}}
 }}>
  <input type="hidden" name="googlePlaceId" value={placeId}/>
  <input type="hidden" name="reviewedQuote" value={quote?.fingerprint??""}/>
  <input type="hidden" name="requestKey" value={requestKey}/><input type="hidden" name="bundleId" value={bundleId}/>
  <input type="hidden" name="rentalItems" value={JSON.stringify(lines)}/>
  <input type="hidden" name="staffAddons" value={JSON.stringify(selectedAddons.map(({catalogId,quantity})=>({catalogId,quantity})) )}/>
  <input type="hidden" name="setupProductIds" value={JSON.stringify(setupProductIds)}/>
  <label>Existing customer<select name="existingCustomer" value={existingCustomer} onChange={event=>{clearAddressSelection();const customer=customers.find(item=>item.id===event.target.value);setExistingCustomer(event.target.value);setCustomerDetails(customer?{firstName:customer.firstName,lastName:customer.lastName,phone:customer.phone,email:customer.email,address:customer.address,city:customer.city||"Mesa",zip:customer.zip}:blankCustomerDetails);}}><option value="">Enter customer below</option>{customers.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select><small>Selecting a customer fills their saved contact details and primary service address. You can adjust the event address below.</small></label>
  <label>First name<input name="firstName" value={customerDetails.firstName} onChange={event=>updateCustomer({firstName:event.target.value})}/></label><label>Last name<input name="lastName" value={customerDetails.lastName} onChange={event=>updateCustomer({lastName:event.target.value})}/></label>
  <label>Phone<input name="phone" type="tel" required value={customerDetails.phone} onChange={event=>updateCustomer({phone:event.target.value})}/></label><label>Email <small>Optional</small><input name="email" type="email" value={customerDetails.email} onChange={event=>updateCustomer({email:event.target.value})}/></label>
  <label className="wide toggle-row"><input name="smsConsent" type="checkbox" value="true"/><span><b>Customer explicitly agrees to receive booking-related text messages</b><small>{disclosure}</small></span></label>
  <label>Rental date<input required name="rentalDate" type="date" min={new Date().toISOString().slice(0,10)} value={rentalDate} onChange={event=>setRentalDate(event.target.value)}/></label>
  {packages.length>0&&<fieldset className="wide assisted-rental-items"><legend>Rental package (optional)</legend><label>Package<select value={bundleId} onChange={event=>{setBundleId(event.target.value);setOverride(false);setSetupProductIds([]);if(event.target.value)setRows(current=>current.filter(row=>row.id));}}><option value="">No package</option>{packages.map(pkg=><option key={pkg.id} value={pkg.id}>{pkg.name} · {money(pkg.weekdayCents)} weekday / {money(pkg.weekendCents)} weekend</option>)}</select></label>
   {packages.filter(pkg=>pkg.id===bundleId).map(pkg=><div key={pkg.id}>{pkg.description&&<small>{pkg.description}</small>}<p>Includes {pkg.items.map(line=>`${line.quantity} × ${items.find(item=>item.id===line.inventoryItemId)?.name??'Rental'}`).join(' · ')}</p></div>)}
  </fieldset>}
  <fieldset className="wide assisted-rental-items"><legend>Individual rentals{bundleId?' (optional)':''}</legend>
   {rows.map((row,index)=>{const item=items.find(item=>item.id===row.id);let lineTotal='—';try{if(Number.isSafeInteger(Number(row.quantity))&&Number(row.quantity)>0)lineTotal=money(assistedMoneyCents(row.price)*Number(row.quantity));}catch{/* Keep incomplete input unformatted. */}
    return <div className="assisted-rental-line" key={row.key}>
     <label>Rental {index+1}<select required value={row.id} onChange={e=>{const selected=items.find(item=>item.id===e.target.value);setSetupProductIds(current=>current.filter(id=>id!==row.id));update(row.key,{id:e.target.value,price:selected?(selected.daily_price_cents/100).toFixed(2):'0.00',quantity:'1'});}}><option value="">Choose rental</option>{items.map(item=><option key={item.id} value={item.id} disabled={item.stock_quantity<1||rows.some(other=>other.key!==row.key&&other.id===item.id)}>{item.name}</option>)}</select></label>
     <label>Unit price<input aria-label={`Unit price for rental ${index+1}`} required type="number" min="0" step="0.01" value={row.price} onChange={e=>update(row.key,{price:e.target.value})}/></label>
     <label>Quantity<input aria-label={`Quantity for rental ${index+1}`} required type="number" min="1" step="1" max={item?.allow_quantity?item.stock_quantity:1} value={row.quantity} onChange={e=>update(row.key,{quantity:e.target.value})}/></label>
     <div><small>Line total</small><p>{lineTotal}</p></div>
     <button type="button" className="text-button" aria-label={`Remove rental ${index+1}`} onClick={()=>{setQuote(undefined);setSetupProductIds(current=>current.filter(id=>id!==row.id));setRows(current=>current.filter(other=>other.key!==row.key));}}>Remove</button>
    </div>;
   })}
   <button type="button" className="button secondary" onClick={()=>{setQuote(undefined);setRows(current=>[...current,{key:nextKey.current++,id:'',quantity:'1',price:'0.00'}]);}}>+ Add another rental</button>
   <p>For more than one of the same rental, increase its quantity. The quote applies date pricing to catalog rates. Enter an agreed unit price to override it.</p>
  </fieldset>
  {setupService&&<fieldset className="wide assisted-rental-items"><legend>{setupService.name}</legend><p>{setupService.description||"Optional setup and teardown. Select eligible products; all rented units of each selected product are included."}</p>{items.map(item=>{const quantity=lines.filter(line=>line.inventoryItemId===item.id).reduce((sum,line)=>sum+line.quantity,0)+(packages.find(pkg=>pkg.id===bundleId)?.items.find(line=>line.inventoryItemId===item.id)?.quantity??0);if(!quantity)return null;const override=Object.hasOwn(setupService.productOverrides,item.id)?setupService.productOverrides[item.id]:undefined;const rate=override!==undefined?override:setupService.pricesByCategory[item.category??""];if(rate===undefined||rate===null)return null;const checked=setupProductIds.includes(item.id);return <label className="toggle-row" key={`setup-${item.id}`}><input type="checkbox" checked={checked} onChange={event=>setSetupProductIds(current=>event.target.checked?[...new Set([...current,item.id])]:current.filter(id=>id!==item.id))}/><span><b>{item.name} × {quantity}</b><small>{rate===0?"Complimentary setup":`${money(rate)} per unit · applies to all selected units`}</small></span></label>;})}<small>Pricing, minimum adjustments, tax, discounts, and deposits are recalculated authoritatively when you review the quote.</small></fieldset>}
  {addons.length>0&&<fieldset className="wide assisted-rental-items"><legend>Booking add-ons</legend><p>Add these before sending the quote. They are included in the total and deposit calculation.</p>{addons.map(addon=>{const quantity=addonQuantities[addon.id]??0;return <label className="toggle-row" key={addon.id}><input type="checkbox" checked={quantity>0} onChange={event=>setAddonQuantities(current=>({...current,[addon.id]:event.target.checked?1:0}))}/><span><b>{addon.name} · {money(addon.unitPriceCents)}</b>{addon.description&&<small>{addon.description}</small>}{addon.isTaxable&&<small>Taxable; review the tax amount below.</small>}</span></label>;})}</fieldset>}
  <label>Address<input ref={addressRef} required name="address" autoComplete="off" value={customerDetails.address} onChange={event=>{clearAddressSelection();updateCustomer({address:event.target.value});}}/><small>{addressNotice||(googleMapsApiKey?"Choose a Google suggestion to verify the address and calculate delivery.":"Google address suggestions are not configured.")}</small></label><label>City<input name="city" value={customerDetails.city} onChange={event=>{clearAddressSelection();updateCustomer({city:event.target.value});}}/></label><label>ZIP<input required name="zip" value={customerDetails.zip} onChange={event=>{clearAddressSelection();updateCustomer({zip:event.target.value});}}/></label>
  <div className="wide"><button type="button" className="button secondary" disabled={deliveryStatus==="loading"||!customerDetails.address||!customerDetails.city||!customerDetails.zip} onClick={()=>void verifyAddress(placeId)}>Verify address & calculate delivery</button></div>
  <label>Rental subtotal<input name="subtotal" type="number" min="0" step="0.01" required readOnly={Boolean(bundleId)||!override} value={override&&!bundleId?subtotal:totals?((totals.subtotal-addonSubtotal)/100).toFixed(2):''} onChange={e=>setSubtotal(e.target.value)}/></label>
  {!bundleId&&<label className="toggle-row"><input name="overrideSubtotal" type="checkbox" value="true" checked={override} onChange={e=>{setSubtotal(((totals?.itemSubtotal??0)/100).toFixed(2));setOverride(e.target.checked);}}/>Override subtotal</label>}
  <label>Discount<input required name="discount" type="number" min="0" step="0.01" value={discount} onChange={e=>setDiscount(e.target.value)}/></label>
  <label>Delivery<input required name="delivery" type="number" min="0" step="0.01" readOnly={autoDelivery||ruleLoading} value={delivery} onChange={e=>setDelivery(e.target.value)}/><small>{ruleLoading?"Calculating delivery…":ruleNotice||(autoDelivery?"Calculated from delivery settings and rental rules.":"Enter a fee if automatic delivery pricing is disabled.")}</small></label>
  <label className="toggle-row"><input name="overrideMinimumTotal" type="checkbox" value="true" checked={overrideMinimumTotal} onChange={e=>setOverrideMinimumTotal(e.target.checked)}/>Override minimum total<small>Allow this manual booking below the furniture minimum. Delivery is still calculated.</small></label>
  <label>Tax<input readOnly value={quote?money(quote.taxCents):''}/></label>
  <label>Total<input readOnly value={quote?money(quote.totalCents):''}/></label>
  <label>Deposit due<input required={depositOverride} name="deposit" type="number" min="0" step="0.01" readOnly={!depositOverride} value={depositValue} onChange={e=>setDeposit(e.target.value)}/><small>{`${depositPercent}% before tax unless overridden. Tax is due with the final balance.`}</small></label>
  <label className="toggle-row"><input name="overrideDeposit" value="true" type="checkbox" checked={depositOverride} onChange={e=>{setDeposit(depositValue||'0');setDepositOverride(e.target.checked);}}/>Override deposit</label>
  {quote&&<p className="wide">Quoted subtotal {money(quote.subtotalCents)} · Remaining balance {money(quote.remainingBalanceCents)}</p>}
  {error&&<p className="workspace-notice error wide" role="alert">{error}</p>}
  {quote&&<p className="wide">Create Booking records the full amount as unpaid. It does not collect payment or send a link, email, or text. No automatic collection is scheduled by this action. Any later collection requires the applicable booking terms and authorization.</p>}
  {!quote?<button className="button" name="creationMode" value="payment_link" disabled={pending||ruleLoading||!!ruleNotice||deliveryStatus==="loading"||deliveryStatus==="error"||(!bundleId&&!lines.length)||rows.some(row=>!row.id)}>Review quote</button>:<>
   <button className="button secondary" name="creationMode" value="create_only" disabled={pending||ruleLoading||!!ruleNotice||deliveryStatus==="loading"||deliveryStatus==="error"||(!bundleId&&!lines.length)||rows.some(row=>!row.id)}>{pending?"Creating…":"Create Booking — Unpaid"}</button>
   <button className="button" name="creationMode" value="payment_link" disabled={pending||ruleLoading||!!ruleNotice||deliveryStatus==="loading"||deliveryStatus==="error"||(!bundleId&&!lines.length)||rows.some(row=>!row.id)}>{pending?"Checking booking…":zeroTotal?"Create & Confirm Booking":"Create & Send Payment Link"}</button>
  </>}
  <Link href={`/app/${slug}/jobs`}>Cancel</Link>
 </form>;
}
