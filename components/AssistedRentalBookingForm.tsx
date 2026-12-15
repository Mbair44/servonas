"use client";
import Link from "next/link";
import {useRef,useState} from "react";
import {useRouter} from "next/navigation";
import {createEmergencyAssistedBooking} from "@/app/app/[businessSlug]/assisted-booking/actions";
import {assistedMoneyCents,assistedRentalTotals,type AssistedRentalItem} from "@/lib/assistedRentalItems";

type Row={key:number;id:string;quantity:string;price:string};
type AssistedCustomer={id:string;label:string;firstName:string;lastName:string;phone:string;email:string;address:string;city:string;zip:string};
type CustomerDetails=Omit<AssistedCustomer,"id"|"label">;
type AssistedBookingAddon={id:string;name:string;description:string|null;unitPriceCents:number;isTaxable:boolean};
type SetupService={enabled:true;name:string;description:string|null;minimumChargeCents:number;pricesByCategory:Record<string,number>;productOverrides:Record<string,number|null>};
type AssistedPackage={id:string;name:string;description:string|null;weekdayCents:number;weekendCents:number;items:{inventoryItemId:string;quantity:number}[]};
const money=(cents:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
const blankCustomerDetails:CustomerDetails={firstName:"",lastName:"",phone:"",email:"",address:"",city:"Mesa",zip:""};
export function AssistedRentalBookingForm({slug,items,packages=[],customers,addons,setupService=null,disclosure,requestKey,depositPercent}:{slug:string;items:(AssistedRentalItem&{category?:string})[];packages?:AssistedPackage[];customers:AssistedCustomer[];addons:AssistedBookingAddon[];setupService?:SetupService|null;disclosure:string;requestKey:string;depositPercent:number}){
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
 const updateCustomer=(patch:Partial<CustomerDetails>)=>setCustomerDetails(current=>({...current,...patch}));
 const update=(key:number,patch:Partial<Row>)=>setRows(current=>current.map(row=>row.key===key?{...row,...patch}:row));
 let totals:ReturnType<typeof assistedRentalTotals>|null=null;
 let lines:{inventoryItemId:string;quantity:number;unitPriceCents:number}[]=[];
 const selectedAddons=addons.flatMap(addon=>{const quantity=addonQuantities[addon.id]??0;return quantity>0?[{catalogId:addon.id,quantity,addon}]:[];});
 const addonSubtotal=selectedAddons.reduce((sum,selection)=>sum+selection.addon.unitPriceCents*selection.quantity,0);
 try{
  lines=rows.map(row=>({inventoryItemId:row.id,quantity:Number(row.quantity),unitPriceCents:assistedMoneyCents(row.price)}));
  if(lines.some(line=>!Number.isSafeInteger(line.quantity)||line.quantity<1))throw Error('Invalid quantity');
  const rentalSubtotal=override?assistedMoneyCents(subtotal):lines.reduce((sum,line)=>sum+line.unitPriceCents*line.quantity,0);
  totals=assistedRentalTotals(lines,{discount:assistedMoneyCents(discount),delivery:assistedMoneyCents(delivery),tax:0,deposit:0,subtotalOverride:rentalSubtotal+addonSubtotal});
 }catch{/* Invalid/incomplete input remains visible for correction, never submitted as zero. */}
 const zeroTotal=quote?.totalCents===0,depositValue=depositOverride?deposit:quote?(quote.depositCents/100).toFixed(2):'';
 return <form className="booking-settings-form" onChange={()=>setQuote(undefined)} onSubmit={async event=>{
  event.preventDefault();if(submitting.current)return;
  submitting.current=true;setPending(true);setError('');
  const form=new FormData(event.currentTarget,event.nativeEvent.submitter);let navigating=false;
  try{const result=await createEmergencyAssistedBooking(slug,form);if(result.error)setError(result.error);else if(result.quote)setQuote(result.quote);else if(result.url){navigating=true;router.push(result.url);return;}}
  catch{setError('Could not complete the booking. Your entries are preserved; retry to continue the same request.');}
  finally{if(!navigating){submitting.current=false;setPending(false);}}
 }}>
  <input type="hidden" name="reviewedQuote" value={quote?.fingerprint??""}/>
  <input type="hidden" name="requestKey" value={requestKey}/><input type="hidden" name="bundleId" value={bundleId}/>
  <input type="hidden" name="rentalItems" value={JSON.stringify(lines)}/>
  <input type="hidden" name="staffAddons" value={JSON.stringify(selectedAddons.map(({catalogId,quantity})=>({catalogId,quantity})) )}/>
  <input type="hidden" name="setupProductIds" value={JSON.stringify(setupProductIds)}/>
  <label>Existing customer<select name="existingCustomer" value={existingCustomer} onChange={event=>{const customer=customers.find(item=>item.id===event.target.value);setExistingCustomer(event.target.value);setCustomerDetails(customer?{firstName:customer.firstName,lastName:customer.lastName,phone:customer.phone,email:customer.email,address:customer.address,city:customer.city||"Mesa",zip:customer.zip}:blankCustomerDetails);}}><option value="">Enter customer below</option>{customers.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select><small>Selecting a customer fills their saved contact details and primary service address. You can adjust the event address below.</small></label>
  <label>First name<input name="firstName" value={customerDetails.firstName} onChange={event=>updateCustomer({firstName:event.target.value})}/></label><label>Last name<input name="lastName" value={customerDetails.lastName} onChange={event=>updateCustomer({lastName:event.target.value})}/></label>
  <label>Phone<input name="phone" type="tel" required value={customerDetails.phone} onChange={event=>updateCustomer({phone:event.target.value})}/></label><label>Email <small>Optional</small><input name="email" type="email" value={customerDetails.email} onChange={event=>updateCustomer({email:event.target.value})}/></label>
  <label className="wide toggle-row"><input name="smsConsent" type="checkbox" value="true"/><span><b>Customer explicitly agrees to receive booking-related text messages</b><small>{disclosure}</small></span></label>
  <label>Rental date<input required name="rentalDate" type="date" min={new Date().toISOString().slice(0,10)} value={rentalDate} onChange={event=>setRentalDate(event.target.value)}/></label>
  {packages.length>0&&<fieldset className="wide assisted-rental-items"><legend>Rental package</legend><label className="toggle-row"><input type="radio" name="packageChoice" checked={!bundleId} onChange={()=>{setBundleId('');setRows([{key:0,id:'',quantity:'1',price:'0.00'}]);setSetupProductIds([]);}}/><span><b>Individual rentals</b><small>Choose individual items below.</small></span></label>{packages.map(pkg=><label className="toggle-row" key={pkg.id}><input type="radio" name="packageChoice" checked={bundleId===pkg.id} onChange={()=>{setBundleId(pkg.id);setRows(pkg.items.map((line,index)=>({key:index,id:line.inventoryItemId,quantity:String(line.quantity),price:((items.find(item=>item.id===line.inventoryItemId)?.daily_price_cents??0)/100).toFixed(2)})));setOverride(false);setSetupProductIds([]);}}/><span><b>{pkg.name} · {money(pkg.weekdayCents)} weekday / {money(pkg.weekendCents)} weekend</b>{pkg.description&&<small>{pkg.description}</small>}<small>{pkg.items.map(line=>`${line.quantity} × ${items.find(item=>item.id===line.inventoryItemId)?.name??'Rental'}`).join(' · ')}</small></span></label>)}</fieldset>}
  {!bundleId&&<fieldset className="wide assisted-rental-items"><legend>Rental items</legend>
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
  </fieldset>}
  {bundleId&&<p className="wide">Package contents are expanded into canonical inventory lines. Availability is revalidated atomically when this booking is created.</p>}
  {setupService&&<fieldset className="wide assisted-rental-items"><legend>{setupService.name}</legend><p>{setupService.description||"Optional setup and teardown. Select eligible products; all rented units of each selected product are included."}</p>{rows.map(row=>{const item=items.find(candidate=>candidate.id===row.id);if(!item)return null;const override=Object.hasOwn(setupService.productOverrides,item.id)?setupService.productOverrides[item.id]:undefined;const rate=override!==undefined?override:setupService.pricesByCategory[item.category??""];if(rate===undefined||rate===null)return null;const checked=setupProductIds.includes(item.id);return <label className="toggle-row" key={`setup-${item.id}`}><input type="checkbox" checked={checked} onChange={event=>setSetupProductIds(current=>event.target.checked?[...new Set([...current,item.id])]:current.filter(id=>id!==item.id))}/><span><b>{item.name} × {row.quantity}</b><small>{rate===0?"Complimentary setup":`${money(rate)} per unit · applies to all selected units`}</small></span></label>;})}<small>Pricing, minimum adjustments, tax, discounts, and deposits are recalculated authoritatively when you review the quote.</small></fieldset>}
  {addons.length>0&&<fieldset className="wide assisted-rental-items"><legend>Booking add-ons</legend><p>Add these before sending the quote. They are included in the total and deposit calculation.</p>{addons.map(addon=>{const quantity=addonQuantities[addon.id]??0;return <label className="toggle-row" key={addon.id}><input type="checkbox" checked={quantity>0} onChange={event=>setAddonQuantities(current=>({...current,[addon.id]:event.target.checked?1:0}))}/><span><b>{addon.name} · {money(addon.unitPriceCents)}</b>{addon.description&&<small>{addon.description}</small>}{addon.isTaxable&&<small>Taxable; review the tax amount below.</small>}</span></label>;})}</fieldset>}
  <label>Address<input required name="address" value={customerDetails.address} onChange={event=>updateCustomer({address:event.target.value})}/></label><label>City<input name="city" value={customerDetails.city} onChange={event=>updateCustomer({city:event.target.value})}/></label><label>ZIP<input required name="zip" value={customerDetails.zip} onChange={event=>updateCustomer({zip:event.target.value})}/></label>
  <label>Rental subtotal<input name="subtotal" type="number" min="0" step="0.01" required readOnly={Boolean(bundleId)||!override} value={bundleId?(packages.find(pkg=>pkg.id===bundleId)?((rentalDate&&[0,5,6].includes(new Date(`${rentalDate}T12:00:00`).getDay())?packages.find(pkg=>pkg.id===bundleId)!.weekendCents:packages.find(pkg=>pkg.id===bundleId)!.weekdayCents)/100).toFixed(2):''):override?subtotal:totals?(totals.itemSubtotal/100).toFixed(2):''} onChange={e=>setSubtotal(e.target.value)}/></label>
  {!bundleId&&<label className="toggle-row"><input name="overrideSubtotal" type="checkbox" value="true" checked={override} onChange={e=>{setSubtotal(((totals?.itemSubtotal??0)/100).toFixed(2));setOverride(e.target.checked);}}/>Override subtotal</label>}
  <label>Discount<input required name="discount" type="number" min="0" step="0.01" value={discount} onChange={e=>setDiscount(e.target.value)}/></label>
  <label>Delivery<input required name="delivery" type="number" min="0" step="0.01" value={delivery} onChange={e=>setDelivery(e.target.value)}/></label>
  <label>Tax<input readOnly value={quote?money(quote.taxCents):''}/></label>
  <label>Total<input readOnly value={quote?money(quote.totalCents):''}/></label>
  <label>Deposit due<input required={depositOverride} name="deposit" type="number" min="0" step="0.01" readOnly={!depositOverride} value={depositValue} onChange={e=>setDeposit(e.target.value)}/><small>{`${depositPercent}% of the full booking total unless overridden.`}</small></label>
  <label className="toggle-row"><input name="overrideDeposit" value="true" type="checkbox" checked={depositOverride} onChange={e=>{setDeposit(depositValue||'0');setDepositOverride(e.target.checked);}}/>Override deposit</label>
  {quote&&<p className="wide">Quoted subtotal {money(quote.subtotalCents)} · Remaining balance {money(quote.remainingBalanceCents)}</p>}
  {error&&<p className="workspace-notice error wide" role="alert">{error}</p>}
  {quote&&<p className="wide">Create Booking records the full amount as unpaid. It does not collect payment or send a link, email, or text. No automatic collection is scheduled by this action. Any later collection requires the applicable booking terms and authorization.</p>}
  {!quote?<button className="button" name="creationMode" value="payment_link" disabled={pending||!lines.length||!rows.length||rows.some(row=>!row.id)}>Review quote</button>:<>
   <button className="button secondary" name="creationMode" value="create_only" disabled={pending||!lines.length||!rows.length||rows.some(row=>!row.id)}>{pending?"Creating…":"Create Booking — Unpaid"}</button>
   <button className="button" name="creationMode" value="payment_link" disabled={pending||!lines.length||!rows.length||rows.some(row=>!row.id)}>{pending?"Checking booking…":zeroTotal?"Create & Confirm Booking":"Create & Send Payment Link"}</button>
  </>}
  <Link href={`/app/${slug}/jobs`}>Cancel</Link>
 </form>;
}
